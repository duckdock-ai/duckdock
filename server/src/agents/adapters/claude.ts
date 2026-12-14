import { homedir } from 'node:os';
import { join } from 'node:path';
import { real } from './duckdock/scope.js';
import { measuredOf } from './contextUsage.js';
import { claudeReads, claudeSettingSources, nearRulesOnce, rulesChain } from './projectRules.js';
import { agentEnv } from './hostEnv.js';
import { noticeDue } from './turnsNotice.js';
import { prefixKey, prefixTurn } from './prefixKey.js';
import type { Options, SDKAssistantMessage, SDKMessage, SDKResultMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { query } from '../claudeCode.js';
import { pulseMeter } from '../pulse.js';
import { m } from '../../platform/i18n.js';
import { RESULT_OUTPUT_CHARS, RESULT_TEXT_CHARS, summarize, type AfterVerdict, type AgentEvent, type AgentRuntime, type Isolation, RunSpec } from './types.js';
import { subagentMeter } from './claudeSubagents.js';

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (c?.type === 'text' ? c.text : '')).join('\n');
  return '';
}

export const toolInput = (input: unknown): Record<string, unknown> => (input && typeof input === 'object' && !Array.isArray(input) ? Object.fromEntries(Object.entries(input)) : {});

function resultImages(content: unknown): { type: string; data: string }[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((c) => (c?.type === 'image' && c.source?.type === 'base64' ? [{ type: String(c.source.media_type), data: String(c.source.data) }] : []));
}

export interface Turns { seen: Set<string>; noticed: boolean; ended: string | null; took: Map<string, number> }
export const turnsOf = (): Turns => ({ seen: new Set(), noticed: false, ended: null, took: new Map() });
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

export const addedContext = (added: string) => (added ? { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, additionalContext: added } } : {});

export function optionsFor(spec: RunSpec, turns: Turns): Options {
  const near = nearRulesOnce(spec.cwd, claudeReads(spec.repoSettings === true));
  const options: Options = {
    cwd: spec.cwd,
    abortController: spec.abort,
    permissionMode: 'acceptEdits',
    settingSources: claudeSettingSources(spec.repoSettings === true),
    systemPrompt: { type: 'preset', preset: 'claude_code', append: [spec.systemPrompt, rulesChain(spec.cwd, claudeReads(spec.repoSettings === true))].filter(Boolean).join('\n\n') },
    maxTurns: spec.maxTurns,
    ...(spec.isolation ? { sandbox: sandboxOf(spec.isolation) } : {}),
    env: agentEnv(spec.env),
    forwardSubagentText: true,
    canUseTool: async (name, input) => {
      const v = await spec.guard(name, input, false);
      return v.allow ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: v.reason ?? m().deniedByPolicy };
    },
    hooks: {
      PreToolUse: [{
        ...(spec.asksPerson ? { timeout: GUARD_WAIT_S, onFailure: 'block' as const } : {}),
        hooks: [async (input) => {
          if (input.hook_event_name !== 'PreToolUse') return {};
          const v = await spec.guard(input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>, true);
          if (v.allow) return {};
          const denied = { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const, permissionDecisionReason: v.reason ?? m().deniedByPolicy } };
          return v.end ? { ...denied, ...endedBy(turns, v.end) } : denied;
        }],
      }],
      PostToolUse: [{
        hooks: [async (input) => {
          if (input.hook_event_name !== 'PostToolUse') return {};
          const after = answered(spec, turns, { tool: input.tool_name, input: input.tool_input, id: input.tool_use_id, ok: true, ms: input.duration_ms });
          const notes = [after.note, input.agent_id ? '' : near.touched(toolInput(input.tool_input)), !input.agent_id && noticeNow(turns, spec.maxTurns) ? m().turnsNotice(turns.seen.size, spec.maxTurns) : ''].filter(Boolean).join('\n\n');
          return { ...(notes ? { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, additionalContext: notes } } : {}), ...(after.end ? endedBy(turns, after.end) : {}) };
        }],
      }],
      PostToolUseFailure: [{
        hooks: [async (input) => {
          if (input.hook_event_name !== 'PostToolUseFailure' || input.is_interrupt) return {};
          const after = answered(spec, turns, { tool: input.tool_name, input: input.tool_input, id: input.tool_use_id, ok: false, ms: input.duration_ms });
          return { ...(after.note ? { hookSpecificOutput: { hookEventName: 'PostToolUseFailure' as const, additionalContext: after.note } } : {}), ...(after.end ? endedBy(turns, after.end) : {}) };
        }],
      }],
      PostCompact: [{ hooks: [async () => { near.forget(); return {}; }] }],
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

interface Answered { tool: string; input: unknown; id: string; ok: boolean; ms: number | undefined }
function answered(spec: RunSpec, turns: Turns, call: Answered): AfterVerdict {
  const ms = call.ms ?? 0;
  turns.took.set(call.id, ms);
  const input = call.input && typeof call.input === 'object' ? (call.input as Record<string, unknown>) : {};
  return spec.after?.({ tool: call.tool, input, ok: call.ok, ms }) ?? {};
}
function endedBy(turns: Turns, reason: string) {
  turns.ended ??= reason;
  return { continue: false, stopReason: reason };
}

function assistantEvents(msg: SDKAssistantMessage): AgentEvent[] {
  const events: AgentEvent[] = [];
  for (const block of msg.message.content) {
    if (block.type === 'text' && block.text.trim()) events.push({ type: 'message', text: block.text });
    else if (block.type === 'tool_use') events.push({ type: 'tool_call', name: block.name, summary: summarize(block.input), id: block.id, input: block.input });
  }
  return events;
}

function toolResultEvents(msg: Extract<SDKMessage, { type: 'user' }>, took: Map<string, number>): AgentEvent[] {
  const events: AgentEvent[] = [];
  if (!Array.isArray(msg.message.content)) return events;
  for (const block of msg.message.content) {
    if (block.type !== 'tool_result') continue;
    const text = resultText(block.content);
    const ms = took.get(block.tool_use_id);
    took.delete(block.tool_use_id);
    events.push({ type: 'tool_result', ok: !block.is_error, text: text.slice(0, RESULT_TEXT_CHARS), id: block.tool_use_id, output: text.slice(0, RESULT_OUTPUT_CHARS), images: resultImages(block.content), ...(ms === undefined ? {} : { ms }), result: msg.tool_use_result });
  }
  return events;
}

function resultEvents(msg: SDKResultMessage, ended: string | null): AgentEvent[] {
  if (ended) return [{ type: 'usage', turns: msg.num_turns }, { type: 'finished', ok: false, error: ended }];
  const finished: AgentEvent = msg.subtype === 'success' && !msg.is_error ? { type: 'finished', ok: true } : { type: 'finished', ok: false, error: msg.subtype === 'success' ? msg.result : msg.subtype, outOfTurns: msg.subtype === 'error_max_turns' };
  return [{ type: 'usage', turns: msg.num_turns }, finished];
}

const MS_IN_SECOND = 1000;
function eventsOf(msg: SDKMessage, turns: Turns): AgentEvent[] {
  if (msg.type === 'system' && msg.subtype === 'init') return [{ type: 'started', sessionId: msg.session_id, model: msg.model }];
  if (msg.type === 'assistant' && !msg.parent_tool_use_id) return assistantEvents(msg);
  if (msg.type === 'user' && !msg.parent_tool_use_id) return toolResultEvents(msg, turns.took);
  if (msg.type === 'result') return resultEvents(msg, turns.ended);
  if (msg.type === 'rate_limit_event' && msg.rate_limit_info.status === 'rejected') return [{ type: 'limited', until: msg.rate_limit_info.resetsAt ? msg.rate_limit_info.resetsAt * MS_IN_SECOND : null }];
  return [];
}

export const taskCacheTtl = (spec: Pick<RunSpec, 'resumedAfterPerson'>): '5m' | '1h' => (spec.resumedAfterPerson ? '1h' : '5m');

export const claudeCode: AgentRuntime = {
  id: 'claude-code',
  label: 'Claude Code',
  forks: true,
  available: async () => true,
  sessionFiles: claudeSessionFiles,
  sandboxShuts: (env) => [configDirOf(env)],

  async *start(spec: RunSpec): AsyncGenerator<AgentEvent> {
    const turns = turnsOf();
    const subagents = subagentMeter();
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
        yield* subagents.take(msg);
        yield* eventsOf(msg, turns);
      }
    } finally {
      opening.answered();
    }
    if (!finished) yield { type: 'finished', ok: false, error: turns.ended ?? m().sessionNoResult };
  },
};
