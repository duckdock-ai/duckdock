import { toolActivity } from './toolActivity.js';
import { realpathSync } from 'node:fs';
import { isAbsolute, relative } from 'node:path';
import { readJson } from '../platform/stored.js';
import { saveFile } from '../platform/files.js';
import { keptApp } from '../platform/appViews.js';
import { type AgentEventHandlers, type AgentEventOf } from '../agents/adapters/types.js';
import { addEvent, noteTouched, taskTouched, countRunDetail, setEventDetail, setRunContext, setRunModel, getTask, setTask, type Agent } from '../db.js';
import { markFailed, markLimited, runFailure } from '../agents/connections.js';
import { noteLimit } from '../agents/usage.js';
import { setTaskPulse } from '../agents/pulse.js';
import { m } from '../platform/i18n.js';
import { AgentRun, Started, agentSessions, type RunPlan } from './agentRun.js';
import { PLAN_CHANGES, plannedBy } from '../agents/plan.js';
import { PLAN_EVENT, planDone, planNow, planText } from '../agents/plan.shared.js';
import { WEB_TOOLS } from './researchModel.js';
import { browserWrote } from './browser.js';
import { DUCKDOCK_TOOL } from '../platform/toolServer.js';
import { announce } from '../platform/lifecycle.js';

const ACTIVITY_CHARS = 80;
const INPUT_VALUE_CHARS = 4000;
function keepSession(taskId: string, started: Started) {
  const now = getTask(taskId);
  if (!now || !started.session) return;
  setTask(taskId, { sessions: JSON.stringify({ ...readJson(now.sessions, agentSessions, {}), [started.sessionKey]: started.session }) }, false);
}

const THINKING_LOST = 'thinking_lost';
const THINKING_FALLBACK = 'thinking_fallback';
interface Live { run: AgentRun; started: Started }
const beat = () => ({ heartbeat: Date.now() });
const doing = (text: string) => text.slice(0, ACTIVITY_CHARS);

export const onAgentEvent: AgentEventHandlers<Live> = {
  started: (ev, { run, started }) => {
    run.spend.ranOn(ev.model ?? '');
    setRunModel(run.state.runId, run.spend.model());
    started.session = { id: ev.sessionId };
    keepSession(run.task.id, started);
    setTask(run.task.id, { ...beat(), session_id: ev.sessionId, activity: doing(m().thinking) }, false);
  },
  thinking: () => {},
  draft: () => {},
  message: (ev, { run, started }) => {
    run.lastMessage = ev.text;
    addEvent(run.task.id, 'agent', started.agent.name, ev.text, { runId: run.state.runId });
    setTask(run.task.id, { ...beat(), activity: doing(m().thinking) }, false);
  },
  tool_call: (ev, { run, started }) => {
    if (planCalled(run, ev)) return;
    toolCalled(run, started.agent, ev);
    touched(run, ev);
    const shot = browserWrote(ev.name, ev.input, run.worktree);
    if (shot) run.browserWrote = [...(run.browserWrote ?? []), shot];
    setTask(run.task.id, { ...beat(), activity: doing(toolActivity(ev.name, inWorktree(ev.summary, worktreeRoots(run.worktree)))) }, false);
  },
  tool_result: (ev, { run, started }) => {
    const planned = planAnswered(run, started.agent, ev);
    if (!planned) toolAnswered(run, started.agent, ev);
    setTask(run.task.id, { ...beat(), ...(planned ? { activity: doing(planned) } : {}) }, false);
  },
  usage: (ev, { run }) => {
    const now = getTask(run.task.id);
    setTask(run.task.id, { ...beat(), turns: (now?.turns ?? 0) + ev.turns }, false);
  },
  pulse: (ev, { run }) => {
    run.pulse = ev.pulse;
    run.spend.pulse(ev.pulse);
    setTaskPulse(run.task.id, ev.pulse);
    setTask(run.task.id, beat(), false);
  },
  subagent: (ev, { run, started }) => {
    run.spend.subagent(ev.spend);
    if (ev.spend.done) subagentEnded(run, started.agent, ev.spend.id);
  },
  context: (ev, { run }) => { setRunContext(run.state.runId, JSON.stringify(ev.measured)); },
  compacted: (ev, { run }) => { addEvent(run.task.id, 'system', 'dock', (ev.how === 'pruned' ? m().prunedOutputs(ev.before, ev.after) : m().compacted(ev.before, ev.after)), { runId: run.state.runId }); },
  thinking_lost: (ev, { run }) => {
    countRunDetail(run.state.runId, ev.fallback ? THINKING_FALLBACK : THINKING_LOST, ev.fallback ? 1 : ev.blocks);
    addEvent(run.task.id, 'system', 'dock', m().thinkingLost(ev.blocks, ev.reason, ev.fallback), { runId: run.state.runId });
  },
  limited: (ev, { run, started }) => {
    run.limited = true;
    if (ev.until) markLimited(started.connectionId, ev.until); else run.limitNoted = noteLimit(started.connectionId);
  },
  finished: (ev, { run, started }) => {
    run.ok = ev.ok;
    run.error = ev.error ?? '';
    if (ev.outOfTurns) { run.outOfTurns = started.agent.max_turns; run.turnsSummary = ev.summary ?? ''; }
    const failure = ev.ok ? null : runFailure(ev);
    run.failure = failure ?? undefined;
    if (failure === 'rate_limit') { run.limited = true; run.limitNoted = noteLimit(started.connectionId); }
    const failed = failure ? markFailed(started.connectionId, run.error, failure) : null;
    if (failed) run.refused = m().connectionFailed(failed.name, failed.detail);
  },
};

const planOfRun = (run: AgentRun): RunPlan => (run.plan ??= { items: [], event: null, open: new Map() });

function planCalled(run: AgentRun, ev: AgentEventOf<'tool_call'>): boolean {
  const name = ev.name.replace(DUCKDOCK_TOOL, '');
  if (!PLAN_CHANGES.includes(name) || !ev.id) return false;
  planOfRun(run).open.set(ev.id, { name, input: ev.input });
  return true;
}

function planAnswered(run: AgentRun, agent: Agent, ev: AgentEventOf<'tool_result'>): string | null {
  const plan = run.plan;
  const call = ev.id ? plan?.open.get(ev.id) : undefined;
  if (!plan || !call || !ev.id) return null;
  plan.open.delete(ev.id);
  if (!ev.ok) return null;
  const items = plannedBy(plan.items, { ...call, result: ev.data });
  const now = planNow(items);
  const line = now ? now.active || now.text : m().planLine(planDone(items), items.length);
  if (planText(items) !== planText(plan.items)) {
    plan.items = items;
    if (plan.event === null) plan.event = addEvent(run.task.id, PLAN_EVENT, agent.name, line, { runId: run.state.runId, detail: planText(items) }).id;
    else setEventDetail(plan.event, planText(items), line);
  }
  return line;
}

const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const PATH_KEYS = ['file_path', 'notebook_path'];
export function editedPath(worktree: string, tool: string, input: unknown): string | null {
  if (!EDIT_TOOLS.has(tool) || !worktree || !input || typeof input !== 'object') return null;
  const given = PATH_KEYS.map((key): unknown => Reflect.get(input, key)).find((value) => typeof value === 'string');
  if (typeof given !== 'string') return null;
  const inside = relative(worktree, given);
  return inside && !inside.startsWith('..') && !isAbsolute(inside) ? inside : null;
}
function touched(run: AgentRun, ev: AgentEventOf<'tool_call'>): void {
  const path = editedPath(run.worktree, ev.name, ev.input);
  if (!path) return;
  const now = taskTouched(getTask(run.task.id) ?? run.task);
  if (now.files.includes(path)) return;
  noteTouched(run.task.id, { files: [...now.files, path].sort() });
  announce('filesTouched', { taskId: run.task.id });
}

function realOf(path: string): string {
  try { return realpathSync(path); } catch { return path; }
}

function worktreeRoots(worktree: string): string[] {
  return [...new Set([realOf(worktree), worktree])].sort((a, b) => b.length - a.length).map((root) => `${root}/`);
}

const inWorktree = (text: string, roots: string[]) => roots.reduce((cut, root) => cut.replaceAll(root, ''), text);

function toolCalled(run: AgentRun, agent: Agent, ev: AgentEventOf<'tool_call'>): string {
  const { task, state: { runId }, worktree } = run;
  run.called += 1;
  if (WEB_TOOLS.has(ev.name)) run.webRead = true;
  const roots = worktreeRoots(worktree);
  const line = `${ev.name} ${inWorktree(ev.summary, roots)}`.trim();
  const detail = { tool: ev.name, input: shortInput(ev.input, roots) };
  run.lastCall = { id: addEvent(task.id, 'tool', agent.name, line, { runId, detail: JSON.stringify(detail) }).id, detail };
  if (ev.id) run.calls.set(ev.id, run.lastCall);
  return line;
}

function toolAnswered(run: AgentRun, agent: Agent, ev: AgentEventOf<'tool_result'>) {
  const call = ev.id ? run.calls.get(ev.id) : run.lastCall;
  if (call) {
    const images = (ev.images ?? []).slice(0, 2).flatMap((p) => { try { return [saveFile(p.type, p.data)]; } catch { return []; } });
    const app = ev.app ? keptApp(ev.app) : null;
    setEventDetail(call.id, JSON.stringify({ ...call.detail, ok: ev.ok, ...(ev.ms === undefined ? {} : { ms: ev.ms }), output: ev.output ?? ev.text, images, ...(app ? { app } : {}) }));
    if (ev.id) run.calls.delete(ev.id);
  }
  const refusedForSpend = run.parked ? ev.text.includes(run.parked) : false;
  if (!ev.ok && !refusedForSpend) addEvent(run.task.id, 'tool_error', agent.name, ev.text, { runId: run.state.runId });
}

function subagentEnded(run: AgentRun, agent: Agent, id: string) {
  const one = run.spend.subagents().find((s) => s.id === id);
  if (!one) return;
  const detail = { subagent: one.agent, model: one.model, tools: one.tools, ms: one.ms, ...one.spent };
  addEvent(run.task.id, 'subagent', agent.name, m().subagentSpent(one.agent, one.model, one.spent.weighted, one.tools), { runId: run.state.runId, detail: JSON.stringify(detail) });
}

function shortInput(input: unknown, roots: string[]): unknown {
  if (!input || typeof input !== 'object') return input ?? null;
  return Object.fromEntries(Object.entries(input as Record<string, unknown>).map(([k, v]) => {
    const text = typeof v === 'string' ? v : JSON.stringify(v) ?? '';
    const cut = inWorktree(text, roots).slice(0, INPUT_VALUE_CHARS);
    return [k, typeof v === 'string' || text.length > INPUT_VALUE_CHARS ? cut : v];
  }));
}
