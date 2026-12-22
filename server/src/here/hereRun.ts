import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { runtimes } from '../agents/adapters/index.js';
import { handleAgentEvent, type AgentEventHandlers, type AgentRuntime, type RunSpec } from '../agents/adapters/types.js';
import { ConnectionRefused, connectionEnv, modelFor, requireConnection } from '../agents/connections.js';
import { addHereLine, addHereSpend, endRunRow, getAgent, getHereSession, getProject, listAgents, newId, setHereLine, setHereSession, startRunRow, RUN_KIND, type Agent, type Connection, type HereLine, type HereRole, type HereSession, type Project } from '../db.js';
import { skillNames } from '../db/skillNames.js';
import { runToolParts } from '../flows/bridge.js';
import { emptyOutcome } from '../flows/runtools.js';
import { fileWriters, isolated, isolationOf, localReachOf, refuseShutPlace, runTemp, toolCacheEnv } from '../flows/policy.js';
import { memoryBriefFor, type ToolContext } from '../knowledge/memory.js';
import { runSkills, skillsPrompt } from '../knowledge/skills.js';
import { sharedTools } from '../agents/toolservers.js';
import { allowedHosts } from '../projects/hosts.js';
import { environmentBrief } from '../projects/environments.js';
import { announce } from '../platform/bus.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { m } from '../platform/i18n.js';
import { proseRulesText } from '../platform/prose.js';
import type { Actor } from '../platform/command.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import type { Pulse } from '../agents/pulse.shared.js';
import { runSpend, type RunSpend } from '../agents/runSpend.js';
import type { HereLineShown } from './here.shared.js';
import { hereGuard, hostsOf } from './hereGuard.js';
import { windowOf } from './hereWindow.js';
import { beginTurn, endTurn, showLive, takeNext, turnOf } from './hereState.js';

import { keepTurnStart } from './turnUndo.js';
const OUTPUT_TAIL_CHARS = 4000;
const INPUT_CHARS = 20_000;
const PERCENT = 100;
const HERE_TOOLS = ['memory_search', 'memory_read', 'memory_outline', 'skill_read'];

export const shownLine = (line: HereLine): HereLineShown => ({ id: line.id, ts: line.ts, role: line.role, text: line.text, detail: line.detail });
export function sayLine(sessionId: string, role: HereRole, text: string, detail = ''): HereLine {
  const line = addHereLine(sessionId, role, text, detail);
  announce({ type: 'here_line', session_id: sessionId, line: shownLine(line) });
  return line;
}

export function hereAgent(session: Pick<HereSession, 'agent_id'>, readOnly = false): Agent | undefined {
  return getAgent(session.agent_id) ?? listAgents().find((a) => (a.read_only === 1) === readOnly);
}

export interface Turn { session: HereSession; text: string; actor: Actor; agent: Agent; readOnly: boolean; keepSession: boolean; said: HereRole }

const stopped = new Set<string>();
const undone = new Map<string, string[]>();
export const noteUndone = (sessionId: string, paths: string[]): void => { undone.set(sessionId, paths); };
function notesBefore(sessionId: string): string {
  const paths = undone.get(sessionId);
  undone.delete(sessionId);
  return [stopped.delete(sessionId) ? m().here.wasStopped : '', paths ? m().here.wasUndone(paths) : ''].filter(Boolean).join('\n\n');
}
export const hereSystemPrompt = (agent: Pick<Agent, 'prompt'>): string => [m().here.prompt, agent.prompt, proseRulesText(), m().replyIn].filter(Boolean).join('\n\n');

const readingIn = new Map<string, boolean>();
export function hereModeNote(was: boolean | undefined, readOnly: boolean): string {
  if (readOnly) return was === true ? '' : m().here.reviewPrompt;
  return was === true ? m().here.writesAgain : '';
}
function modeNoteOf(turn: Turn, sessionId: string | null): string {
  const note = hereModeNote(sessionId ? readingIn.get(turn.session.id) : undefined, turn.readOnly);
  if (turn.keepSession) readingIn.set(turn.session.id, turn.readOnly);
  return note;
}

async function firstBrief(project: Project, session: HereSession, text: string, skills: string): Promise<string> {
  const hosts = isolated(project) ? m().internetBrief(allowedHosts(project)) : '';
  return [m().here.placeBrief(session.folder), await memoryBriefFor(project.id, text), environmentBrief(project.id), hosts, hosts ? m().here.hostsBrief : '', skills].filter(Boolean).join('\n\n');
}

async function specOf(turn: Turn, abort: AbortController): Promise<{ spec: RunSpec; runtime: AgentRuntime; connection: Connection; close: () => void }> {
  const { session, agent, readOnly } = turn;
  const project = getProject(session.project_id);
  const runtime = runtimes[session.runtime];
  if (!project || !runtime) throw new Error(m().unknownRuntime(session.runtime));
  if (!(await runtime.available())) throw new Error(m().runtimeMissing(runtime.label));
  const connection = await requireConnection({ ...agent, runtime: session.runtime, connection_id: session.connection_id });
  const model = modelFor(connection, session.model || agent.model);
  const refused = await runtime.refusal?.(connection.id, model);
  if (refused) throw new Error(refused);
  const scratch = join(tmpdir(), `duckdock-sandbox-here-${session.id}`);
  const env = { ...(runtime.ownTools ? {} : connectionEnv(connection)), ...runTemp(scratch), ...(isolated(project) ? toolCacheEnv(DUCKDOCK_HOME, project.repo_path) : {}) };
  refuseShutPlace(runtime, session.folder, connectionEnv(connection), isolated(project));
  const isolation = isolated(project) ? isolationOf({ worktree: session.folder, repo: project.repo_path, home: DUCKDOCK_HOME, scratch, readOnly, user: homedir(), runtime: runtime.sessionFiles?.(session.folder, env) ?? [], branch: null, local: localReachOf(hostsOf(session)), ownCheckout: true }) : undefined;
  const skills = runSkills(project, skillNames(agent.skills), runtime.id === 'claude-code');
  const ctx: ToolContext = { projectId: project.id, taskId: null, author: agent.name, readOnly, role: readOnly ? 'review' : 'work', outcome: emptyOutcome(), skills, worktree: session.folder, only: HERE_TOOLS };
  const own = runToolParts(ctx, runtime.ownTools === true);
  const sessionId = turn.keepSession ? session.session_id : null;
  const brief = sessionId ? '' : await firstBrief(project, session, turn.text, skillsPrompt(skills));
  const note = turn.keepSession ? notesBefore(session.id) : '';
  const mode = modeNoteOf(turn, sessionId);
  const spec: RunSpec = {
    cwd: session.folder, taskId: null, connectionId: connection.id, native: own.native, asksPerson: true,
    prompt: [brief, note, mode, turn.text].filter(Boolean).join('\n\n---\n\n'),
    systemPrompt: hereSystemPrompt(agent), model, maxTurns: agent.max_turns, sessionId, abort, env,
    tools: { ...sharedTools(), ...own.tools },
    guard: hereGuard({ session, readOnly, isolation, signal: abort.signal, actor: turn.actor, agent: agent.name }),
    ...(readOnly ? { withoutTools: fileWriters() } : {}),
    ...(isolation ? { isolation } : {}),
  };
  return { spec, runtime, connection, close: own.close };
}

interface Watch { turn: Turn; open: Map<string, number>; calls: Map<number, { name: string; input: Record<string, unknown> }>; last: number | null; steps: number; pulse: Pulse | null; spend: RunSpend; input: number; window: number | null; ok: boolean; error: string }

const toolName = (name: string) => name.replace(DUCKDOCK_TOOL, '');
const inputOf = (input: unknown): Record<string, unknown> => (input && typeof input === 'object' && !Array.isArray(input) ? Object.fromEntries(Object.entries(input).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, INPUT_CHARS) : v])) : {});

const handlers: AgentEventHandlers<Watch> = {
  thinking: () => {},
  draft: () => {},
  started: (ev, w) => {
    w.spend.ranOn(ev.model ?? '');
    if (w.turn.keepSession) setHereSession(w.turn.session.id, { session_id: ev.sessionId });
  },
  message: (ev, w) => { sayLine(w.turn.session.id, w.turn.said, ev.text); },
  tool_call: (ev, w) => {
    const call = { name: toolName(ev.name), input: ev.input === undefined ? { summary: ev.summary } : inputOf(ev.input) };
    const line = sayLine(w.turn.session.id, 'step', call.name, JSON.stringify({ ...call, ok: null, output: '' }));
    w.calls.set(line.id, call);
    if (ev.id) w.open.set(ev.id, line.id);
    w.last = line.id;
    w.steps += 1;
    showLive(w.turn.session.id, { tool: call.name });
  },
  tool_result: (ev, w) => {
    const id = (ev.id ? w.open.get(ev.id) : undefined) ?? w.last;
    if (id === null || id === undefined) return;
    if (ev.id) w.open.delete(ev.id);
    if (id === w.last) w.last = null;
    const output = (ev.output ?? ev.text).slice(-OUTPUT_TAIL_CHARS);
    setHereLine(id, JSON.stringify({ ...w.calls.get(id), ok: ev.ok, output, ...(ev.ms === undefined ? {} : { ms: ev.ms }) }));
    w.calls.delete(id);
    announce({ type: 'here_step', session_id: w.turn.session.id, line: id, ok: ev.ok, output });
    showLive(w.turn.session.id, { tool: '' });
  },
  usage: () => {},
  limited: (ev, w) => { sayLine(w.turn.session.id, 'system', m().here.limited(ev.until)); },
  pulse: (ev, w) => {
    const last = ev.pulse.input - w.input;
    w.input = ev.pulse.input;
    w.pulse = ev.pulse;
    w.spend.pulse(ev.pulse);
    showLive(w.turn.session.id, last > 0 && w.window ? { pulse: ev.pulse, context: Math.min(PERCENT, Math.round((last / w.window) * PERCENT)) } : { pulse: ev.pulse });
  },
  subagent: (ev, w) => { w.spend.subagent(ev.spend); },
  thinking_lost: () => {},
  compacted: (ev, w) => { sayLine(w.turn.session.id, 'system', (ev.how === 'pruned' ? m().prunedOutputs(ev.before, ev.after) : m().compacted(ev.before, ev.after))); },
  context: () => {},
  finished: (ev, w) => { w.ok = ev.ok; w.error = ev.outOfTurns ? m().here.outOfTurns : ev.error ?? ''; },
};

const watchOf = (turn: Turn, model: string, connection: Connection, window: number | null): Watch => ({ turn, open: new Map(), calls: new Map(), last: null, steps: 0, pulse: null, spend: runSpend(model, connection), input: 0, window, ok: false, error: '' });

async function turnRan(turn: Turn, abort: AbortController): Promise<void> {
  const started = Date.now();
  const runId = newId();
  const made = await specOf(turn, abort);
  if (!turn.readOnly) await keepTurnStart(turn.session);
  startRunRow({ id: runId, kind: RUN_KIND.here, projectId: turn.session.project_id, agent: turn.agent.name, runtime: made.runtime.id, model: made.spec.model, connectionId: made.connection.id });
  const w = watchOf(turn, made.spec.model, made.connection, await windowOf(made.connection.id, made.spec.model));
  const cutOf = () => turnOf(turn.session.id)?.cut ?? null;
  try {
    for await (const ev of made.runtime.start(made.spec)) handleAgentEvent(handlers, ev, w);
  } catch (e) {
    if (!cutOf()) throw e;
  } finally {
    made.close();
    const spentNow = w.spend.total();
    endRunRow(runId, w.ok ? 'ok' : 'error', spentNow, w.spend.model());
    addHereSpend(turn.session.id, spentNow);
    announce({ type: 'here_session', session_id: turn.session.id });
  }
  const cut = cutOf();
  if (cut) { stopped.add(turn.session.id); sayLine(turn.session.id, 'system', cut === 'stop' ? m().here.stoppedLine : m().here.interruptedLine); }
  else if (!w.ok) sayLine(turn.session.id, 'system', m().here.failed(w.error));
  sayLine(turn.session.id, 'summary', JSON.stringify({ ms: Date.now() - started, steps: w.steps, tokens: spent(w) }));
}
const spent = (w: Watch) => (w.pulse?.input ?? 0) + (w.pulse?.tokens ?? 0);

export const hereFailedLine = (e: unknown): string => (e instanceof ConnectionRefused ? e.message : m().here.failed(e instanceof Error ? e.message : String(e)));

export async function runTurn(turn: Turn): Promise<void> {
  const id = turn.session.id;
  const abort = beginTurn(id);
  try {
    await turnRan(turn, abort);
  } catch (e) {
    sayLine(id, 'system', hereFailedLine(e));
  } finally {
    endTurn(id);
  }
  const next = takeNext(id);
  const fresh = getHereSession(id);
  const agent = fresh ? hereAgent(fresh) : undefined;
  if (next !== null && fresh && agent) await startHereTurn({ ...turn, session: fresh, agent, text: next, readOnly: false, keepSession: true, said: 'agent' });
}

export function startHereTurn(turn: Turn): Promise<void> {
  if (turn.said === 'agent') sayLine(turn.session.id, 'user', turn.text);
  return runTurn(turn);
}
