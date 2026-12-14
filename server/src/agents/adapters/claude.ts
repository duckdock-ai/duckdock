import { homedir } from 'node:os';
import { join } from 'node:path';
import { real } from './duckdock/scope.js';
import { measuredOf } from './contextUsage.js';
import { claudeRulesOf, claudeSettingSources } from './projectRules.js';
import { agentEnv } from './hostEnv.js';
import { noticeDue } from './turnsNotice.js';
import { failsClosed } from './guarded.js';
import { prefixKey, prefixTurn } from './prefixKey.js';
import type { Options, SDKAssistantMessage, SDKMessage, SDKResultMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { query } from '../claudeCode.js';
import { pulseMeter } from '../pulse.js';
import { m } from '../../platform/i18n.js';
import { RESULT_OUTPUT_CHARS, RESULT_TEXT_CHARS, summarize, type AgentEvent, type AgentRuntime, type Isolation, RunSpec } from './types.js';

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (c?.type === 'text' ? c.text : '')).join('\n');
  return '';
}

function resultImages(content: unknown): { type: string; data: string }[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((c) => (c?.type === 'image' && c.source?.type === 'base64' ? [{ type: String(c.source.media_type), data: String(c.source.data) }] : []));
}

interface Turns { seen: Set<string>; noticed: boolean }
function noticeNow(turns: Turns, max: number): boolean {
  if (!noticeDue(turns.seen.size, max, turns.noticed)) return false;
  turns.noticed = true;
  return true;
}

const SLUG_CHARS = 200;
export const GUARD_WAIT_S = 3600;
const configDirOf = (env: Record<string, string>) => agentEnv(env).CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
export function claudeSessionFiles(cwd: string, env: Record<string, string>): string[] {
  const slug = real(cwd).replace(/[^a-zA-Z0-9]/g, '-');
  return slug.length > SLUG_CHARS ? [] : [join(configDirOf(env), 'projects', slug)];
}

function sandboxOf(isolation: Isolation): NonNullable<Options['sandbox']> {
  return {
    enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
    network: { allowedDomains: [], allowLocalBinding: true },
    filesystem: { allowWrite: isolation.write, denyWrite: isolation.denyWrite, denyRead: isolation.denyRead, allowRead: isolation.read },
  };
}

export function optionsFor(spec: RunSpec, turns: Turns): Options {
  const guard = failsClosed(spec.guard);
  const options: Options = {
    cwd: spec.cwd,
    abortController: spec.abort,
    permissionMode: 'acceptEdits',
    settingSources: claudeSettingSources(spec.repoSettings === true),
    systemPrompt: { type: 'preset', preset: 'claude_code', append: [spec.systemPrompt, claudeRulesOf(spec.cwd, spec.repoSettings === true)].filter(Boolean).join('\n\n') },
    maxTurns: spec.maxTurns,
    ...(spec.isolation ? { sandbox: sandboxOf(spec.isolation) } : {}),
    env: agentEnv(spec.env),
    canUseTool: async (name, input) => {
      const v = await guard(name, input, false);
      return v.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: v.reason ?? m().deniedByPolicy };
    },
    hooks: {
      PreToolUse: [{
        onFailure: 'block',
        ...(spec.asksPerson ? { timeout: GUARD_WAIT_S } : {}),
        hooks: [async (input) => {
          if (input.hook_event_name !== 'PreToolUse') return {};
          const v = await guard(input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>, true);
          if (v.allow) return {};
          return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: v.reason ?? m().deniedByPolicy } };
        }],
      }],
      PostToolUse: [{
        hooks: [async (input) => {
          if (input.hook_event_name !== 'PostToolUse' || input.agent_id || !noticeNow(turns, spec.maxTurns)) return {};
          return { hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: m().turnsNotice(turns.seen.size, spec.maxTurns) } };
        }],
      }],
    },
  };
  if (Object.keys(spec.tools).length) options.mcpServers = spec.tools;
  if (spec.withoutTools?.length) options.disallowedTools = spec.withoutTools;
  if (spec.plugins?.length) options.plugins = spec.plugins.map((path) => ({ type: 'local', path }));
  options.settings = { promptCacheTtl: taskCacheTtl(spec), ...(spec.pluginConfigs && Object.keys(spec.pluginConfigs).length ? { pluginConfigs: spec.pluginConfigs } : {}) };
  if (spec.model) options.model = spec.model;
  if (spec.effort) options.effort = spec.effort;
  if (spec.sessionId) options.resume = spec.sessionId;
  if (spec.sessionId && spec.fork) options.forkSession = true;
  return options;
}

function assistantEvents(msg: SDKAssistantMessage): AgentEvent[] {
  const events: AgentEvent[] = [];
  for (const block of msg.message.content) {
    if (block.type === 'text' && block.text.trim()) events.push({ type: 'message', text: block.text });
    else if (block.type === 'tool_use') events.push({ type: 'tool_call', name: block.name, summary: summarize(block.input), id: block.id, input: block.input });
  }
  return events;
}

function toolResultEvents(msg: Extract<SDKMessage, { type: 'user' }>): AgentEvent[] {
  const events: AgentEvent[] = [];
  if (!Array.isArray(msg.message.content)) return events;
  for (const block of msg.message.content) {
    if (block.type !== 'tool_result') continue;
    const text = resultText(block.content);
    events.push({ type: 'tool_result', ok: !block.is_error, text: text.slice(0, RESULT_TEXT_CHARS), id: block.tool_use_id, output: text.slice(0, RESULT_OUTPUT_CHARS), images: resultImages(block.content) });
  }
  return events;
}

function resultEvents(msg: SDKResultMessage): AgentEvent[] {
  const finished: AgentEvent = msg.subtype === 'success' && !msg.is_error ? { type: 'finished', ok: true } : { type: 'finished', ok: false, error: msg.subtype === 'success' ? msg.result : msg.subtype, outOfTurns: msg.subtype === 'error_max_turns' };
  return [{ type: 'usage', turns: msg.num_turns }, finished];
}

const MS_IN_SECOND = 1000;
function eventsOf(msg: SDKMessage): AgentEvent[] {
  if (msg.type === 'system' && msg.subtype === 'init') return [{ type: 'started', sessionId: msg.session_id }];
  if (msg.type === 'assistant' && !msg.parent_tool_use_id) return assistantEvents(msg);
  if (msg.type === 'user' && !msg.parent_tool_use_id) return toolResultEvents(msg);
  if (msg.type === 'result') return resultEvents(msg);
  if (msg.type === 'rate_limit_event' && msg.rate_limit_info.status === 'rejected') return [{ type: 'limited', until: msg.rate_limit_info.resetsAt ? msg.rate_limit_info.resetsAt * MS_IN_SECOND : null }];
  return [];
}

export const taskCacheTtl = (spec: Pick<RunSpec, 'resumedAfterPerson'>): '5m' | '1h' => (spec.resumedAfterPerson ? '1h' : '5m');

export const claudeCode: AgentRuntime = {
  id: 'claude-code',
  label: 'Claude Code',
  forks: true,
  available: async () => true,
  meets: () => true,
  sessionFiles: claudeSessionFiles,
  sandboxShuts: (env) => [configDirOf(env)],

  async *start(spec: RunSpec): AsyncGenerator<AgentEvent> {
    const turns: Turns = { seen: new Set(), noticed: false };
    const options = optionsFor(spec, turns);
    let finished = false;
    const pictures = spec.images ?? [];
    async function* withPictures(): AsyncGenerator<SDKUserMessage> {
      const content = [
        ...pictures.map((p) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: p.type, data: p.data } })),
        { type: 'text' as const, text: spec.prompt },
      ];
      yield { type: 'user', message: { role: 'user', content }, parent_tool_use_id: null } as SDKUserMessage;
    }
    const meter = pulseMeter(Date.now(), taskCacheTtl(spec) === '1h');
    yield { type: 'pulse', pulse: meter.pulse() };
    const opening = await prefixTurn(prefixKey(options), spec.abort.signal);
    try {
      const session = query({ prompt: pictures.length ? withPictures() : spec.prompt, options: { ...options, includePartialMessages: true } });
      let measured = false;
      for await (const msg of session) {
        if (msg.type === 'system' && msg.subtype === 'init' && !measured) {
          measured = true;
          const usage = await session.getContextUsage({ detail: 'full' }).catch((e: unknown) => { console.error('duckdock context measure failed:', e instanceof Error ? e.message : String(e)); return null; });
          if (usage) yield { type: 'context', measured: measuredOf(usage) };
        }
        if (msg.type === 'stream_event') {
          if (msg.event.type === 'message_start') opening.answered();
          if (!msg.parent_tool_use_id && meter.take(msg.event)) yield { type: 'pulse', pulse: meter.pulse() };
          continue;
        }
        if (msg.type === 'assistant' && !msg.parent_tool_use_id) turns.seen.add(msg.message.id);
        if (msg.type === 'result') finished = true;
        yield* eventsOf(msg);
      }
    } finally {
      opening.answered();
    }
    if (!finished) yield { type: 'finished', ok: false, error: m().sessionNoResult };
  },
};
