import { spawn } from 'node:child_process';
import { runBounded } from '../../platform/shell.js';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { real } from './duckdock/scope.js';
import { measuredOf } from './contextUsage.js';
import { claudeReads, claudeSettingSources, knowledgeOnce, nearRulesOnce, rulesChain } from './projectRules.js';
import { agentEnv } from './hostEnv.js';
import { elapsedNotes, noticeDue } from './turnsNotice.js';
import { failsClosed } from './guarded.js';
import { prefixKey, prefixTurn } from './prefixKey.js';
import { forkSession, getSessionMessages, type Options, type Query, type SDKAssistantMessage, type SDKMessage, type SDKPartialAssistantMessage, type SDKResultMessage, type SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeRefusal, query } from '../claudeCode.js';
import { withIdleSession } from './idleSession.js';
import { pulseMeter } from '../pulse.js';
import { m } from '../../platform/i18n.js';
import { madeNames, RESULT_OUTPUT_CHARS, RESULT_TEXT_CHARS, summarize, type RunsAt, type AfterVerdict, type AgentEvent, type AgentRuntime, type ContextFilled, type Drafted, type Isolation, type Picture, type RunSpec, type Steered } from './types.js';
import { subagentMeter } from './claudeSubagents.js';
import { standardModel } from '../models.js';
import { sandboxScratchOf } from './claudeScratch.js';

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

export interface Turns { seen: Set<string>; noticed: boolean; ended: string | null; took: Map<string, number>; steer?: () => void; elapsed?: () => string }
export const turnsOf = (): Turns => ({ seen: new Set(), noticed: false, ended: null, took: new Map() });
function noticeNow(turns: Turns, max: number): boolean {
  if (!noticeDue(turns.seen.size, max, turns.noticed)) return false;
  turns.noticed = true;
  return true;
}

const SLUG_CHARS = 200;
export const GUARD_WAIT_S = 3600;
const configDirOf = (env: Record<string, string>) => agentEnv(env).CLAUDE_CONFIG_DIR ?? join(homedir(), '.claude');
const MS_IN_SECOND = 1000;
export function claudeSessionFiles(cwd: string, env: Record<string, string>): string[] {
  const slug = real(cwd).replace(/[^a-zA-Z0-9]/g, '-');
  return slug.length > SLUG_CHARS ? [] : [join(configDirOf(env), 'projects', slug)];
}

const readsOf = (isolation: Isolation): { denyRead: string[]; allowRead: string[] } => (isolation.shut
  ? { denyRead: [...isolation.shut.folders, ...isolation.shut.loose], allowRead: [...isolation.read, ...isolation.shut.kept] }
  : { denyRead: isolation.denyRead, allowRead: isolation.read });
const SOCKETS_BY_PATH = 'darwin';
const TRUST_STORE_SERVICE = 'com.apple.trustd.agent';
const socketsOf = (sockets: string[]) => (platform() === SOCKETS_BY_PATH ? { allowUnixSockets: sockets } : { allowAllUnixSockets: sockets.length > 0 });
function sandboxOf(isolation: Isolation): NonNullable<Options['sandbox']> {
  return {
    enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false,
    network: { allowedDomains: [], allowLocalBinding: false, ...socketsOf(isolation.local.sockets), ...(isolation.trustStore ? { allowMachLookup: [TRUST_STORE_SERVICE] } : {}) },
    filesystem: { allowWrite: isolation.write, denyWrite: isolation.denyWrite, ...readsOf(isolation) },
  };
}

const definedEnv = (env: Record<string, string | undefined>): Record<string, string> => Object.fromEntries(Object.entries(env).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])));
const AWAY_QUIET = { CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' };
const quietAt = (at: RunsAt | undefined): Record<string, string> => (at && !at.here ? AWAY_QUIET : {});

function spawnedAt(at: RunsAt | undefined, cwd: string): Pick<Options, 'spawnClaudeCodeProcess' | 'settingsDelivery'> {
  if (!at || at.here) return {};
  return {
    settingsDelivery: 'initialize',
    spawnClaudeCodeProcess: (o) => {
      const env = definedEnv(o.env);
      const where = o.cwd ?? cwd;
      const run = at.through({ file: o.command, args: o.args }, { interactive: true, env: madeNames(env), cwd: where });
      return spawn(run.file, run.args, { cwd: where, env, signal: o.signal, stdio: ['pipe', 'pipe', 'ignore'] });
    },
  };
}

export const addedContext = (added: string) => (added ? { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, additionalContext: added } } : {});

export function optionsFor(spec: RunSpec, turns: Turns): Options {
  const guard = failsClosed(spec.guard);
  const ownSettings = spec.repoSettings === true && spec.rulesHeld !== true;
  const near = spec.rulesGiven ?? nearRulesOnce(spec.cwd, claudeReads(ownSettings), spec.rulesFiles);
  const known = spec.knowledgeGiven ?? knowledgeOnce(spec.nearKnowledge);
  const options: Options = {
    cwd: spec.cwd,
    abortController: spec.abort,
    permissionMode: 'acceptEdits',
    settingSources: claudeSettingSources(ownSettings),
    systemPrompt: spec.base === 'none' ? spec.systemPrompt : { type: 'preset', preset: 'claude_code', append: [spec.systemPrompt, rulesChain(spec.cwd, claudeReads(ownSettings), spec.rulesFiles)].filter(Boolean).join('\n\n') },
    maxTurns: spec.maxTurns,
    ...(spec.isolation ? { sandbox: sandboxOf(spec.isolation) } : {}),
    env: agentEnv({ ...spec.env, ...(spec.asksPerson ? { MCP_TOOL_TIMEOUT: String(GUARD_WAIT_S * MS_IN_SECOND) } : {}), ...(spec.maxOutput ? { CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(spec.maxOutput) } : {}), ...quietAt(spec.at) }),
    ...spawnedAt(spec.at, spec.cwd),
    forwardSubagentText: true,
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
          if (!input.agent_id) turns.steer?.();
          const v = await guard(input.tool_name, (input.tool_input ?? {}) as Record<string, unknown>, true);
          if (v.allow) return {};
          const denied = { hookSpecificOutput: { hookEventName: 'PreToolUse' as const, permissionDecision: 'deny' as const, permissionDecisionReason: v.reason ?? m().deniedByPolicy } };
          return v.end ? { ...denied, ...endedBy(turns, v.end) } : denied;
        }],
      }],
      PostToolUse: [{
        hooks: [async (input) => {
          if (input.hook_event_name !== 'PostToolUse') return {};
          const after = answered(spec, turns, { tool: input.tool_name, input: input.tool_input, id: input.tool_use_id, ok: true, ms: input.duration_ms, output: input.tool_response });
          const notes = [after.note, input.agent_id ? '' : near.touched(toolInput(input.tool_input)), input.agent_id ? '' : known.touched(toolInput(input.tool_input)), !input.agent_id && noticeNow(turns, spec.maxTurns) ? m().turnsNotice(turns.seen.size, spec.maxTurns) : '', input.agent_id ? '' : turns.elapsed?.() ?? ''].filter(Boolean).join('\n\n');
          return { ...(notes ? { hookSpecificOutput: { hookEventName: 'PostToolUse' as const, additionalContext: notes } } : {}), ...(after.end ? endedBy(turns, after.end) : {}) };
        }],
      }],
      PostToolUseFailure: [{
        hooks: [async (input) => {
          if (input.hook_event_name !== 'PostToolUseFailure' || input.is_interrupt) return {};
          const after = answered(spec, turns, { tool: input.tool_name, input: input.tool_input, id: input.tool_use_id, ok: false, ms: input.duration_ms, output: input.error });
          return { ...(after.note ? { hookSpecificOutput: { hookEventName: 'PostToolUseFailure' as const, additionalContext: after.note } } : {}), ...(after.end ? endedBy(turns, after.end) : {}) };
        }],
      }],
      PostCompact: [{ hooks: [async () => { near.forget(); known.forget(); return {}; }] }],
    },
  };
  if (Object.keys(spec.tools).length) options.mcpServers = spec.tools;
  if (spec.withoutTools?.length) options.disallowedTools = spec.withoutTools;
  if (spec.plugins?.length) options.plugins = spec.plugins.map((path) => ({ type: 'local', path }));
  options.settings = { promptCacheTtl: taskCacheTtl(spec), ...(spec.pluginConfigs && Object.keys(spec.pluginConfigs).length ? { pluginConfigs: spec.pluginConfigs } : {}) };
  if (spec.model) options.model = spec.model;
  if (spec.effort) options.effort = spec.effort;
  if (spec.keep === false) options.persistSession = false;
  if (spec.builtins) options.tools = spec.builtins;
  return { ...options, ...resumeOptions(spec) };
}

function resumeOptions({ sessionId, fork, resumeAt }: RunSpec): Pick<Options, 'resume' | 'forkSession' | 'resumeSessionAt'> {
  if (!sessionId) return {};
  return { resume: sessionId, ...(fork ? { forkSession: true } : {}), ...(resumeAt ? { resumeSessionAt: resumeAt } : {}) };
}

interface Answered { tool: string; input: unknown; id: string; ok: boolean; ms: number | undefined; output: unknown }
function answered(spec: RunSpec, turns: Turns, call: Answered): AfterVerdict {
  const ms = call.ms ?? 0;
  turns.took.set(call.id, ms);
  const input = call.input && typeof call.input === 'object' ? (call.input as Record<string, unknown>) : {};
  return spec.after?.({ tool: call.tool, input, ok: call.ok, ms, output: typeof call.output === 'string' ? call.output : JSON.stringify(call.output ?? null) }) ?? {};
}
function endedBy(turns: Turns, reason: string) {
  turns.ended ??= reason;
  return { continue: false, stopReason: reason };
}

function assistantEvents(msg: SDKAssistantMessage): AgentEvent[] {
  const events: AgentEvent[] = [];
  for (const block of msg.message.content) {
    if (block.type === 'text' && block.text.trim()) events.push({ type: 'message', text: block.text });
    else if (block.type === 'thinking' && block.thinking.trim()) events.push({ type: 'thinking', text: block.thinking });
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
    events.push({ type: 'tool_result', ok: !block.is_error, text: text.slice(0, RESULT_TEXT_CHARS), id: block.tool_use_id, output: text.slice(0, RESULT_OUTPUT_CHARS), images: resultImages(block.content), data: msg.tool_use_result, ...(ms === undefined ? {} : { ms }) });
  }
  return events;
}

const SESSION_GONE = /no conversation found with session id/i;
function failedResult(msg: SDKResultMessage, resumed: boolean): AgentEvent {
  if (msg.subtype === 'success') return { type: 'finished', ok: false, error: msg.result };
  const said = (msg.errors ?? []).join('\n');
  return { type: 'finished', ok: false, error: [m().claudeStoppedWith(msg.subtype), said].filter(Boolean).join('\n'), outOfTurns: msg.subtype === 'error_max_turns', ...(resumed && SESSION_GONE.test(said) ? { sessionGone: true } : {}) };
}
function resultEvents(msg: SDKResultMessage, ended: string | null, resumed: boolean): AgentEvent[] {
  if (ended) return [{ type: 'usage', turns: msg.num_turns }, { type: 'finished', ok: false, error: ended }];
  const finished: AgentEvent = msg.subtype === 'success' && !msg.is_error ? { type: 'finished', ok: true } : failedResult(msg, resumed);
  return [{ type: 'usage', turns: msg.num_turns }, finished];
}

function eventsOf(msg: SDKMessage, turns: Turns, resumed: boolean): AgentEvent[] {
  if (msg.type === 'system' && msg.subtype === 'init') return [{ type: 'started', sessionId: msg.session_id, model: msg.model }];
  if (msg.type === 'system' && msg.subtype === 'compact_boundary') return [{ type: 'compacted', before: msg.compact_metadata.pre_tokens, after: msg.compact_metadata.post_tokens ?? 0 }];
  if (msg.type === 'system' && msg.subtype === 'api_retry') return [{ type: 'draft', draft: { kind: 'retry', attempt: msg.attempt, max: msg.max_retries, delayMs: msg.retry_delay_ms, error: String(msg.error) } }];
  if (msg.type === 'system' && msg.subtype === 'status') return [{ type: 'draft', draft: { kind: 'status', compacting: msg.status === 'compacting' } }];
  if (msg.type === 'assistant' && !msg.parent_tool_use_id && !msg.error) return assistantEvents(msg);
  if (msg.type === 'user' && !msg.parent_tool_use_id) return toolResultEvents(msg, turns.took);
  if (msg.type === 'result') return resultEvents(msg, turns.ended, resumed);
  if (msg.type === 'rate_limit_event' && msg.rate_limit_info.status === 'rejected') return [{ type: 'limited', until: msg.rate_limit_info.resetsAt ? msg.rate_limit_info.resetsAt * MS_IN_SECOND : null }];
  return [];
}

export const taskCacheTtl = (spec: Pick<RunSpec, 'resumedAfterPerson'>): '5m' | '1h' => (spec.resumedAfterPerson ? '1h' : '5m');

type StreamEvent = SDKPartialAssistantMessage['event'];
function drafted(ev: StreamEvent): Drafted | null {
  if (ev.type === 'message_start') return { kind: 'message' };
  if (ev.type === 'content_block_start') {
    const block = ev.content_block;
    if (block.type === 'tool_use') return { kind: 'block', index: ev.index, block: 'tool', name: block.name };
    return block.type === 'text' || block.type === 'thinking' ? { kind: 'block', index: ev.index, block: block.type } : null;
  }
  if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') return { kind: 'delta', index: ev.index, text: ev.delta.text };
  if (ev.type === 'content_block_delta' && ev.delta.type === 'thinking_delta') return { kind: 'delta', index: ev.index, text: ev.delta.thinking };
  return null;
}

const userMessage = (text: string, pictures: Picture[], id?: string): SDKUserMessage => ({
  type: 'user', parent_tool_use_id: null, ...(id ? { uuid: id } : {}),
  message: { role: 'user', content: [...pictures.map((p) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: p.type, data: p.data } })), { type: 'text' as const, text }] },
} as SDKUserMessage);
const steeredMessage = (one: Steered): SDKUserMessage => ({ ...(typeof one === 'string' ? userMessage(one, []) : userMessage(one.text, one.images, one.id)), priority: 'next' } as SDKUserMessage);

function door(first: SDKUserMessage) {
  const sent: SDKUserMessage[] = [first];
  let wake: (() => void) | undefined;
  let closed = false;
  return {
    push(message: SDKUserMessage) { sent.push(message); wake?.(); },
    close() { closed = true; wake?.(); },
    async *messages(): AsyncGenerator<SDKUserMessage> {
      for (;;) {
        const next = sent.shift();
        if (next) { yield next; continue; }
        if (closed) return;
        await new Promise<void>((resolve) => { wake = resolve; });
      }
    },
  };
}

async function filled(session: Query): Promise<AgentEvent[]> {
  const usage = await session.getContextUsage({ detail: 'summary' }).catch(() => undefined);
  if (!usage) return [];
  const fill: ContextFilled = { total: usage.totalTokens, max: usage.maxTokens, model: usage.model, parts: usage.categories.filter((part) => part.tokens > 0 && part.kind !== 'deferred').map((part) => ({ id: part.id ?? '', name: part.name, tokens: part.tokens, kind: part.kind })) };
  return fill.max > 0 ? [{ type: 'context', measured: measuredOf(usage), fill }] : [];
}

async function* measuredAtStart(session: Query): AsyncGenerator<AgentEvent> {
  const usage = await session.getContextUsage({ detail: 'full' }).catch((e: unknown) => { console.error('duckdock context measure failed:', e instanceof Error ? e.message : String(e)); return null; });
  if (usage) yield { type: 'context', measured: measuredOf(usage) };
}

function openedFor(spec: RunSpec, turns: Turns) {
  const pictures = spec.images ?? [];
  const text = spec.compact ? '/compact' : spec.prompt;
  if (!spec.inbox && !pictures.length && !spec.promptId) return { prompt: text, close: () => {} };
  const input = door(userMessage(text, pictures, spec.promptId));
  if (spec.inbox) { const { inbox } = spec; turns.steer = () => { for (const one of inbox.take()) input.push(steeredMessage(one)); }; }
  if (!spec.inbox) input.close();
  return { prompt: input.messages(), close: () => input.close() };
}

const idleOptions = (spec: RunSpec): Options => {
  const { resume: _resume, resumeSessionAt: _at, abortController: _abort, forkSession: _fork, ...fresh } = optionsFor({ ...spec, sessionId: null }, turnsOf());
  return fresh;
};
const IDLE_WITHIN_MS = 30_000;
export const CLAUDE_CODE_ON_PLACE = '2.1.327';
const VERSION_WITHIN_MS = 30_000;
const VERSION = /(\d+)\.(\d+)\.(\d+)/;
const partsOf = (version: string): number[] => (VERSION.exec(version) ?? []).slice(1).map(Number);
export function versionAtLeast(found: string, needed: string): boolean {
  const [have, want] = [partsOf(found), partsOf(needed)];
  if (have.length !== want.length || !have.length) return false;
  for (const [at, part] of have.entries()) { const other = want[at] ?? 0; if (part !== other) return part > other; }
  return true;
}

export async function claudeOnPlace(at: RunsAt, cwd: string, place: string): Promise<string | null> {
  const run = at.through({ file: 'claude', args: ['--version'] }, { interactive: false, env: [], cwd });
  const ran = await runBounded(run.file, run.args, { cwd, env: process.env, timeoutMs: VERSION_WITHIN_MS }).catch(() => null);
  const found = ran?.code === 0 ? ran.stdout.trim() : '';
  if (!found) return m().claudeMissingOnPlace(place);
  return versionAtLeast(found, CLAUDE_CODE_ON_PLACE) ? null : m().claudeTooOldOnPlace(place, found, CLAUDE_CODE_ON_PLACE);
}

async function* claudeSession(spec: RunSpec): AsyncGenerator<AgentEvent> {
  const turns: Turns = { ...turnsOf(), elapsed: elapsedNotes(spec.clock) };
  const subagents = subagentMeter();
  const options = optionsFor(spec, turns);
  let finished = false;
  const meter = pulseMeter(Date.now(), taskCacheTtl(spec) === '1h');
  yield { type: 'pulse', pulse: meter.pulse() };
  const opening = await prefixTurn(prefixKey(options), spec.abort.signal);
  const opened = openedFor(spec, turns);
  const scratchLeft = await sandboxScratchOf(spec);
  try {
    const session = query({ prompt: opened.prompt, options: { ...options, includePartialMessages: true } });
    spec.halt?.addEventListener('abort', () => { session.interrupt().catch(() => spec.abort.abort()); }, { once: true });
    let measured = false;
    for await (const msg of session) {
      if (msg.type === 'system' && msg.subtype === 'init' && !measured && spec.base !== 'none') {
        measured = true;
        yield* measuredAtStart(session);
      }
      if (msg.type === 'stream_event') {
        if (msg.event.type === 'message_start') opening.answered();
        if (msg.parent_tool_use_id) continue;
        if (meter.take(msg.event)) yield { type: 'pulse', pulse: meter.pulse() };
        const draft = spec.streams ? drafted(msg.event) : null;
        if (draft) yield { type: 'draft', draft };
        continue;
      }
      if (msg.type === 'assistant' && !msg.parent_tool_use_id) turns.seen.add(msg.message.id);
      if (msg.type === 'result' && spec.streams) yield* await filled(session);
      yield* subagents.take(msg);
      yield* eventsOf(msg, turns, !!spec.sessionId);
      if (msg.type === 'result') { finished = true; break; }
    }
  } finally {
    opened.close();
    opening.answered();
    scratchLeft();
  }
  if (!finished) yield { type: 'finished', ok: false, error: turns.ended ?? m().sessionNoResult };
}

export const claudeCode: AgentRuntime = {
  id: 'claude-code',
  label: 'Claude Code',
  forks: true,
  guardsEveryCall: true,
  compacts: true,
  available: async () => true,
  meets: () => true,
  searches: () => true,
  sessionFiles: claudeSessionFiles,
  sandboxShuts: (env) => [configDirOf(env)],
  placeRefusal: claudeOnPlace,
  refusal: () => claudeCodeRefusal(),
  history: {
    chain: async (sessionId, cwd) => (await getSessionMessages(sessionId, { dir: cwd })).map((entry) => entry.uuid),
    fork: async (sessionId, cwd, title, upTo) => (await forkSession(sessionId, { dir: cwd, title, ...(upTo ? { upToMessageId: upTo } : {}) })).sessionId,
  },
  commands: (spec) => withIdleSession(idleOptions(spec), IDLE_WITHIN_MS, async (session) => (await session.supportedCommands()).map((one) => ({ name: one.name, description: one.description, hint: one.argumentHint }))),
  measure: (spec) => withIdleSession(idleOptions(spec), IDLE_WITHIN_MS, async (session) => { await session.mcpServerStatus(); return measuredOf(await session.getContextUsage({ detail: 'full' })); }),

  async *start(spec: RunSpec): AsyncGenerator<AgentEvent> {
    const outdated = await claudeCodeRefusal();
    if (outdated) { yield { type: 'finished', ok: false, error: outdated }; return; }
    yield* claudeSession({ ...spec, model: spec.model || await standardModel(spec.connectionId ?? null) });
  },
};
