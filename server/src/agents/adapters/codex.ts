import { READS_ITSELF, rulesChain } from './projectRules.js';
import { PLAN_TOOL } from '../plan.js';
import type { Effort } from '../../platform/effort.shared.js';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { readJson } from '../../platform/stored.js';
import { holdChild } from '../../platform/serverStop.js';
import { m } from '../../platform/i18n.js';
import { spawn, type ChildProcess } from 'node:child_process';
import { createInterface } from 'node:readline';
import { codexRoles, codexTools, skillsText } from './codexTools.js';
import { NO_PLUGIN_PARTS, pluginCommands, withCalledSkill, writtenSkills, type SkillPlace, type SkillRef } from './pluginParts.js';
import { SUBAGENT_TOOL } from './claudeSubagents.js';
import { allowHook, denyHook, guardedCall, hooksConfig } from './codexHooks.js';
import { failsClosed } from './guarded.js';
import { agentEnv } from './hostEnv.js';
import { noticeDue } from './turnsNotice.js';
import { startProxy, type Proxy } from './duckdock/proxy.js';
import { confined, sandboxReady, shellLine } from './duckdock/sandbox.js';
import { portOf, proxyEnv } from './duckdock/shellTool.js';
import type { Pulse } from '../pulse.shared.js';
import { NETWORK_ASK, RESULT_OUTPUT_CHARS, RESULT_TEXT_CHARS, SUMMARY_CHARS, type AgentEvent, type AgentRuntime, type Isolation, type RunSpec, SANDBOXED_NEEDS, type RuntimeNeed, madeNames, throughPlace } from './types.js';
import { programRuns } from '../../people/auth.js';
import { OPENAI_PICTURE_EDGE } from '../openaiApi.js';

const STDERR_TAIL_CHARS = 2000;
const CODEX_SHELL = 'Bash';
const HOOK_TOKEN_BYTES = 24;
export const GUARD_HOOK_S = 120;
export const CODEX_SERVICE_HOSTS = ['api.openai.com', 'chatgpt.com', 'auth.openai.com'];
export const CODEX_SETTINGS = ['config.toml', 'hooks.json', 'hooks', 'rules', 'AGENTS.md', 'AGENTS.override.md', 'skills', 'plugins', 'prompts'];
const CODEX_HOME = '.codex';
const OWN_SANDBOX = 'workspace-write';
const OWN_READ_SANDBOX = 'read-only';
const NO_OWN_SANDBOX = 'danger-full-access';
const DECLINED = 'declined';
const WINDOWS = 'win32';

export const codexEnv = (passed: Record<string, string>, toolServers: Record<string, string>): Record<string, string> => agentEnv({ ...passed, ...toolServers });
export const codexHome = (env: Record<string, string>): string => env.CODEX_HOME ?? join(homedir(), CODEX_HOME);

const item = z.object({
  id: z.string().optional(), type: z.string().optional(), text: z.string().optional(), command: z.unknown().optional(), exit_code: z.number().nullable().optional(),
  aggregated_output: z.unknown().optional(), changes: z.array(z.object({ path: z.string() })).optional(), status: z.string().optional(), tool: z.string().optional(),
  items: z.array(z.object({ text: z.string(), completed: z.boolean() })).optional(),
});
const usage = z.object({ input_tokens: z.number().optional(), cached_input_tokens: z.number().optional(), cache_write_input_tokens: z.number().optional(), output_tokens: z.number().optional() });
const event = z.object({ type: z.string(), thread_id: z.string().optional(), item: item.optional(), usage: usage.optional() });
const hookPayload = z.object({ tool_name: z.string(), tool_input: z.unknown().optional() });
const NO_ITEM: z.infer<typeof item> = {};

const CODEX_EFFORT: Record<Effort, string> = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'xhigh' };
const effortArgs = (spec: RunSpec): string[] => (spec.effort ? ['-c', `model_reasoning_effort=${CODEX_EFFORT[spec.effort]}`] : []);

type CallKind = 'command' | 'patch' | 'tool' | 'agent' | 'search';
const TOOL_KINDS: Record<string, CallKind> = { Bash: 'command', apply_patch: 'patch', spawn_agent: 'agent' };
const ITEM_KINDS: Record<string, CallKind> = { command_execution: 'command', file_change: 'patch', mcp_tool_call: 'tool', web_search: 'search' };
const MCP_PREFIX = 'mcp__';
const SPAWN = 'spawn_agent';
const kindOfTool = (tool: string): CallKind | null => TOOL_KINDS[tool] ?? (tool.startsWith(MCP_PREFIX) ? 'tool' : null);
const kindOfItem = (it: z.infer<typeof item>): CallKind | null => (it.type === 'collab_tool_call' ? (it.tool === SPAWN ? 'agent' : null) : ITEM_KINDS[it.type ?? ''] ?? null);

const imageArgs = (spec: RunSpec): string[] => (spec.images ?? []).flatMap((picture) => (picture.path ? ['--image', picture.path] : []));

export const skillPlaceOf = (spec: RunSpec): SkillPlace => ({ projectDir: spec.cwd, ...(spec.sessionId ? { sessionId: spec.sessionId } : {}), ...(spec.effort ? { effort: spec.effort } : {}) });

export function argsFor(spec: RunSpec, toolArgs: string[], hook: string, skills: SkillRef[] = spec.pluginParts?.skills ?? []): string[] {
  const asked = withCalledSkill(spec.prompt, spec.pluginParts, skillPlaceOf(spec));
  const prompt = spec.sessionId ? asked : [spec.systemPrompt, rulesChain(spec.cwd, READS_ITSELF.agents), skillsText(skills), asked].filter(Boolean).join('\n\n');
  const settings = [
    '-c', `sandbox_mode="${spec.isolation || spec.at?.confines ? NO_OWN_SANDBOX : spec.readsOnly ? OWN_READ_SANDBOX : OWN_SANDBOX}"`, '-c', 'approval_policy="never"', '-c', `hooks=${hook}`,
    ...(spec.isolation ? ['-c', 'web_search="disabled"'] : []), ...effortArgs(spec), ...toolArgs,
  ];
  return spec.sessionId
    ? ['exec', 'resume', spec.sessionId, '--json', ...settings, prompt]
    : ['exec', '--json', ...settings, ...(spec.model ? ['--model', spec.model] : []), ...imageArgs(spec), prompt];
}

function completedEvents(it: z.infer<typeof item>, ms: number | undefined): AgentEvent[] {
  if (it.type === 'agent_message' && it.text) return [{ type: 'message', text: it.text }];
  if (it.type === 'command_execution') return [{ type: 'tool_result', ok: it.exit_code === 0, text: String(it.aggregated_output ?? '').slice(0, RESULT_TEXT_CHARS), output: String(it.aggregated_output ?? '').slice(0, RESULT_OUTPUT_CHARS), ...(ms === undefined ? {} : { ms }) }];
  if (it.type === 'file_change') return [{ type: 'tool_call', name: 'Edit', summary: (it.changes ?? []).map((c) => c.path).join(', ').slice(0, SUMMARY_CHARS) }];
  return [];
}

export function commandTimer(spec: Pick<RunSpec, 'after'>, now: () => number = Date.now) {
  const began = new Map<string, number>();
  let ended: string | null = null;
  return {
    ended: () => ended,
    take(ev: z.infer<typeof event>): number | undefined {
      const it = ev.item;
      if (it?.type !== 'command_execution' || !it.id) return undefined;
      if (ev.type === 'item.started') { began.set(it.id, now()); return undefined; }
      if (ev.type !== 'item.completed') return undefined;
      const ms = now() - (began.get(it.id) ?? now());
      began.delete(it.id);
      const after = spec.after?.({ tool: CODEX_SHELL, input: { command: String(it.command ?? '') }, ok: it.exit_code === 0, ms }) ?? {};
      ended ??= after.end ?? null;
      return ms;
    },
  };
}

const TODO_EVENTS = ['item.started', 'item.updated', 'item.completed'];
function todoEvents(ev: z.infer<typeof event>, seq: number): AgentEvent[] {
  const list = ev.item?.items ?? [];
  const now = list.findIndex((one) => !one.completed);
  const todos = list.map((one, at) => ({ content: one.text, status: one.completed ? 'completed' : at === now ? 'in_progress' : 'pending', activeForm: '' }));
  const id = `${ev.item?.id ?? PLAN_TOOL}:${seq}`;
  return [{ type: 'tool_call', name: PLAN_TOOL, summary: '', id, input: { todos } }, { type: 'tool_result', ok: true, text: '', id }];
}

function eventsOf(ev: z.infer<typeof event>, ms: number | undefined, seq: number): AgentEvent[] {
  if (ev.type === 'thread.started' && ev.thread_id) return [{ type: 'started', sessionId: ev.thread_id }];
  if (TODO_EVENTS.includes(ev.type) && ev.item?.type === 'todo_list') return todoEvents(ev, seq);
  if (ev.type === 'item.started' && ev.item?.type === 'command_execution') return [{ type: 'tool_call', name: CODEX_SHELL, summary: String(ev.item.command ?? '').slice(0, SUMMARY_CHARS), input: { command: String(ev.item.command ?? '') } }];
  if (ev.type === 'item.completed') return completedEvents(ev.item ?? NO_ITEM, ms);
  return [];
}

interface Gate { calls: number; noticed: boolean; allowed: Map<CallKind, number>; seen: Set<string>; stop: AgentEvent | null; child: ChildProcess | null; pulse: Pulse }

function stopWith(gate: Gate, finished: AgentEvent) {
  gate.stop ??= finished;
  gate.child?.kill('SIGTERM');
}

export async function hookAnswer(gate: Gate, spec: RunSpec, body: string): Promise<string> {
  const payload = readJson(body, hookPayload);
  if (!payload) return denyHook(m().codexHookUnread);
  if (gate.calls >= spec.maxTurns) {
    stopWith(gate, { type: 'finished', ok: false, error: m().codexOutOfTurns(spec.maxTurns), outOfTurns: true });
    return denyHook(m().codexOutOfTurns(spec.maxTurns));
  }
  const call = guardedCall(payload.tool_name, payload.tool_input);
  const verdict = await failsClosed(spec.guard)(call.tool, call.input, true);
  if (!verdict.allow) {
    if (verdict.end) stopWith(gate, { type: 'finished', ok: false, error: verdict.end });
    return denyHook(verdict.reason ?? m().deniedByPolicy);
  }
  gate.calls += 1;
  const kind = kindOfTool(payload.tool_name);
  if (kind) gate.allowed.set(kind, (gate.allowed.get(kind) ?? 0) + 1);
  const notice = noticeDue(gate.calls, spec.maxTurns, gate.noticed) ? m().turnsNotice(gate.calls, spec.maxTurns) : '';
  if (notice) gate.noticed = true;
  return allowHook([verdict.note, notice].filter(Boolean).join('\n\n'));
}

export function unguarded(gate: Gate, it: z.infer<typeof item>, searchOpen: boolean): CallKind | null {
  const kind = kindOfItem(it);
  if (!kind || !it.id || gate.seen.has(it.id) || it.status === DECLINED) return null;
  gate.seen.add(it.id);
  if (kind === 'search') return searchOpen ? null : kind;
  const left = gate.allowed.get(kind) ?? 0;
  if (left <= 0) return kind;
  gate.allowed.set(kind, left - 1);
  return null;
}

function tokensFrom(gate: Gate, used: z.infer<typeof usage>): AgentEvent {
  const p = gate.pulse;
  gate.pulse = { ...p, input: p.input + (used.input_tokens ?? 0), cacheRead: (p.cacheRead ?? 0) + (used.cached_input_tokens ?? 0), cacheWrite: (p.cacheWrite ?? 0) + (used.cache_write_input_tokens ?? 0), tokens: p.tokens + (used.output_tokens ?? 0) };
  return { type: 'pulse', pulse: gate.pulse };
}

const PORT_SUFFIX = /:\d+$/;
const hostnameOf = (host: string): string => host.replace(PORT_SUFFIX, '').replace(/^\[|\]$/g, '').toLowerCase();
const hostOf = (url: string | undefined): string[] => { const parsed = url ? URL.parse(url) : null; return parsed ? [parsed.hostname] : []; };

async function gatewayOf(gate: Gate, spec: RunSpec, token: string): Promise<Proxy> {
  const service = new Set([...CODEX_SERVICE_HOSTS, ...hostOf(spec.env.OPENAI_BASE_URL)]);
  const guard = failsClosed(spec.guard);
  return startProxy(
    async (host) => (service.has(hostnameOf(host)) ? { allow: true } : guard(NETWORK_ASK, { host }, false)),
    async (path, body) => (path === `/${token}` ? hookAnswer(gate, spec, body) : null),
    { privates: true },
  );
}

export const hookCommand = (url: string, token: string, timeout: number): string => `curl -sSf --noproxy '*' --max-time ${timeout} -X POST -H 'content-type: application/json' --data-binary @- ${url}/${token}`;

function codexIsolation(isolation: Isolation, home: string, scratch: string): Isolation {
  return {
    ...isolation,
    read: [...isolation.read, home, scratch],
    write: [...isolation.write, home, scratch],
    denyWrite: [...isolation.denyWrite, ...CODEX_SETTINGS.map((name) => join(home, name))],
  };
}

interface Launch { file: string; args: string[]; env: Record<string, string> }
function sandboxedLaunch(spec: RunSpec, args: string[], env: Record<string, string>, place: { proxy: string; scratch: string }): Launch {
  const file = Bun.which('codex', { PATH: env.PATH ?? '' }) ?? 'codex';
  if (!spec.isolation) return { file, args, env };
  const how = confined(shellLine([file, ...args]), codexIsolation(spec.isolation, codexHome(env), place.scratch), 'local', [...portOf(place.proxy), ...(spec.localPorts?.() ?? [])]);
  return { file: how.file, args: how.args, env: { ...env, ...proxyEnv(place.proxy), TMPDIR: place.scratch } };
}

function launchOf(spec: RunSpec, args: string[], env: Record<string, string>, place: { proxy: string; scratch: string }): Launch {
  const launch = sandboxedLaunch(spec, args, env, place);
  return { ...launch, ...throughPlace(spec.at, launch, { interactive: false, env: madeNames(launch.env), cwd: spec.cwd }) };
}

const codexMeets = (need: RuntimeNeed): boolean => {
  if (need === 'pictures') return false;
  return need === 'guard' ? Bun.which('curl') !== null : !SANDBOXED_NEEDS.has(need) || sandboxReady();
};

export const codex: AgentRuntime = {
  id: 'codex',
  label: 'Codex CLI',
  pictureEdge: () => OPENAI_PICTURE_EDGE,
  available: () => programRuns('codex'),
  meets: codexMeets,
  searches: (_connectionId, _model, isolated) => !isolated,
  sessionFiles: (_cwd, env) => [codexHome(env)],
  commands: async (spec) => pluginCommands(spec.pluginParts),

  async *start(spec: RunSpec): AsyncGenerator<AgentEvent> {
    if (spec.isolation && !sandboxReady()) { yield { type: 'finished', ok: false, error: m().sandboxMissing }; return; }
    const gate: Gate = { calls: 0, noticed: false, allowed: new Map(), seen: new Set(), stop: null, child: null, pulse: { started: Date.now(), tokens: 0, input: 0, thinking: null, thought: 0 } };
    const token = randomBytes(HOOK_TOKEN_BYTES).toString('hex');
    const gateway = await gatewayOf(gate, spec, token);
    const scratch = mkdtempSync(join(spec.env.TMPDIR ?? tmpdir(), 'duckdock-codex-'));
    try {
      await spec.at?.reverse(Number(new URL(gateway.url).port));
      yield* run(spec, gate, { token, gateway, scratch });
    } finally {
      gateway.close();
      rmSync(scratch, { recursive: true, force: true });
    }
  },
};

async function* run(spec: RunSpec, gate: Gate, place: { token: string; gateway: Proxy; scratch: string }): AsyncGenerator<AgentEvent> {
  const parts = spec.pluginParts ?? NO_PLUGIN_PARTS;
  const tools = codexTools({ ...spec.tools, ...parts.mcp });
  const roles = (spec.withoutTools ?? []).includes(SUBAGENT_TOOL) ? [] : codexRoles(parts.agents, place.scratch);
  const hook = hooksConfig({ command: hookCommand(place.gateway.url, place.token, GUARD_HOOK_S), timeout: GUARD_HOOK_S }, parts.hooks, process.platform === WINDOWS);
  const skills = writtenSkills(parts.skills, place.scratch, skillPlaceOf(spec));
  const how = launchOf(spec, argsFor(spec, [...tools.args, ...roles], hook, skills), codexEnv(spec.env, tools.env), { proxy: place.gateway.url, scratch: place.scratch });
  const child = spawn(how.file, how.args, { cwd: spec.cwd, stdio: ['ignore', 'pipe', 'pipe'], env: how.env });
  gate.child = child;
  holdChild(child);
  spec.abort.signal.addEventListener('abort', () => child.kill('SIGTERM'));
  spec.halt?.addEventListener('abort', () => child.kill('SIGTERM'));
  let stderr = '';
  child.stderr.on('data', (d) => (stderr = (stderr + d).slice(-STDERR_TAIL_CHARS)));
  const exit = new Promise<number | null>((res) => { child.on('close', res); child.on('error', () => res(1)); });
  yield { type: 'pulse', pulse: gate.pulse };
  const timer = commandTimer(spec);
  let seq = 0;
  for await (const line of createInterface({ input: child.stdout })) {
    const ev = readJson(line, event);
    if (!ev || gate.stop) continue;
    const missed = ev.item ? unguarded(gate, ev.item, !spec.isolation) : null;
    if (missed) { stopWith(gate, { type: 'finished', ok: false, error: m().codexUnguarded(missed) }); continue; }
    if (ev.type === 'turn.completed' && ev.usage) yield tokensFrom(gate, ev.usage);
    yield* eventsOf(ev, timer.take(ev), seq++);
    const ended = timer.ended();
    if (ended) stopWith(gate, { type: 'finished', ok: false, error: ended });
  }
  const code = await exit;
  yield { type: 'usage', turns: gate.calls };
  if (gate.stop) { yield gate.stop; return; }
  yield code === 0 ? { type: 'finished', ok: true } : { type: 'finished', ok: false, error: stderr.trim() || `codex exited with ${code}` };
}
