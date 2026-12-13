import { z } from 'zod';
import { eventsSince, getPipeline, listAgents, projectSpend, routeEventsSince, SIGNAL_EVENT_KINDS, skillChangesSince, stepRowsSince, tasksNow, tasksStartedSince, toolUseSince, type EventRow, type KindSpend, type StepRow } from '../db.js';
import { readJson } from '../platform/stored.js';

export const DAY_MS = 86_400_000;
export const SAMPLE_TASKS = 5;
const REASON_CHARS = 300;
const RETURNED = 'changes';
const FAILED_OUTCOMES = ['fail', 'conflict'];

export interface StepSignal {
  pipeline: string; pipeline_id: string; step: string; kind: string;
  runs: number; passed: number; returned: number; failed: number; held: number; retried: number;
  tokens_per_run: number; returned_in: string[]; failed_in: string[]; held_in: string[]; notes: string[];
}
export interface Rejection { task_id: string; title: string; by: string; reason: string }
export interface Refusal { tool: string; agent: string; reason: string; count: number; tasks: string[] }
export interface ToolErrors { agent: string; count: number; tasks: string[] }
export interface ToolUse { agent: string; calls: number; tools: Record<string, number> }
export interface Lessons { skill: string; changes: number; by: string[]; tasks: string[] }
export interface RouteBack { task_id: string; title: string; by: string; routed_to: string; now_on: string; returned_by_person: boolean; rerouted: boolean; status: string }
export interface Signals {
  project_id: string; days: number; since: number; tasks_worked: number;
  steps: StepSignal[]; rejections: Rejection[]; refusals: Refusal[]; tool_errors: ToolErrors[]; tool_use: ToolUse[];
  spend: KindSpend[]; lessons: Lessons[]; routes_back: RouteBack[];
}

const sample = (list: string[], id: string | null) => { if (id && !list.includes(id) && list.length < SAMPLE_TASKS) list.push(id); };
const fresh = (row: StepRow): StepSignal => ({ pipeline: row.flow_name, pipeline_id: row.flow_id, step: row.name, kind: row.kind, runs: 0, passed: 0, returned: 0, failed: 0, held: 0, retried: 0, tokens_per_run: 0, returned_in: [], failed_in: [], held_in: [], notes: [] });

function countStep(s: StepSignal, row: StepRow) {
  s.runs += 1;
  s.tokens_per_run += row.tokens_in + row.tokens_out;
  if (row.tries > 1) s.retried += 1;
  if (row.outcome === 'pass') s.passed += 1;
  if (row.outcome === RETURNED) { s.returned += 1; sample(s.returned_in, row.task_id); if (row.note && s.notes.length < SAMPLE_TASKS) s.notes.push(row.note.slice(0, REASON_CHARS)); }
  if (row.status === 'failed' || FAILED_OUTCOMES.includes(row.outcome ?? '')) { s.failed += 1; sample(s.failed_in, row.task_id); }
  if (row.status === 'held') { s.held += 1; sample(s.held_in, row.task_id); }
}

export function stepSignals(rows: StepRow[]): StepSignal[] {
  const by = new Map<string, StepSignal>();
  for (const row of rows) {
    const key = `${row.flow_id}\u0000${row.name}`;
    const s = by.get(key) ?? fresh(row);
    by.set(key, s);
    countStep(s, row);
  }
  return [...by.values()].map((s) => ({ ...s, tokens_per_run: s.runs ? Math.round(s.tokens_per_run / s.runs) : 0 }));
}

const correction = z.object({ correction: z.string() });
export const rejectionsOf = (rows: EventRow[]): Rejection[] => rows.flatMap((row) => {
  const said = row.kind === SIGNAL_EVENT_KINDS.review ? readJson(row.detail, correction) : undefined;
  return said ? [{ task_id: row.task_id, title: row.title, by: row.actor, reason: said.correction.slice(0, REASON_CHARS) }] : [];
});

const guarded = z.object({ tool: z.string(), agent: z.string().default(''), reason: z.string().default(''), repeat: z.number().optional() });
export function refusalsOf(rows: EventRow[]): Refusal[] {
  const by = new Map<string, Refusal>();
  for (const row of rows) {
    if (row.kind !== SIGNAL_EVENT_KINDS.guardrail) continue;
    const said = readJson(row.detail, guarded) ?? { tool: row.text.split(':')[0] ?? '', agent: '', reason: row.text, repeat: undefined };
    const reason = (said.repeat ? row.text : said.reason).slice(0, REASON_CHARS);
    const key = `${said.tool}\u0000${said.agent}\u0000${reason}`;
    const r = by.get(key) ?? { tool: said.tool, agent: said.agent, reason, count: 0, tasks: [] };
    by.set(key, r);
    r.count += 1;
    sample(r.tasks, row.task_id);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

export function toolErrorsOf(rows: EventRow[]): ToolErrors[] {
  const by = new Map<string, ToolErrors>();
  for (const row of rows) {
    if (row.kind !== SIGNAL_EVENT_KINDS.toolError) continue;
    const e = by.get(row.actor) ?? { agent: row.actor, count: 0, tasks: [] };
    by.set(row.actor, e);
    e.count += 1;
    sample(e.tasks, row.task_id);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

const routed = z.object({ route: z.object({ by: z.string(), pipeline_id: z.string().nullable(), agent_id: z.string().nullable() }) });
function routeName(pipelineId: string | null, agentId: string | null): string {
  if (agentId) return listAgents().find((a) => a.id === agentId)?.name ?? agentId;
  return pipelineId ? getPipeline(pipelineId)?.name ?? pipelineId : '';
}
export function routesBack(routes: EventRow[], rejections: Rejection[]): RouteBack[] {
  const firsts = new Map<string, { row: EventRow; route: z.infer<typeof routed>['route'] }>();
  for (const row of routes) { const said = readJson(row.detail, routed); if (said && !firsts.has(row.task_id)) firsts.set(row.task_id, { row, route: said.route }); }
  const now = new Map(tasksNow([...firsts.keys()]).map((t) => [t.id, t]));
  return [...firsts.values()].flatMap(({ row, route }) => {
    const task = now.get(row.task_id);
    if (!task) return [];
    const rerouted = task.pipeline_id !== route.pipeline_id || task.agent_id !== route.agent_id;
    const returned = rejections.some((r) => r.task_id === task.id);
    if (!rerouted && !returned) return [];
    return [{ task_id: task.id, title: task.title, by: route.by, routed_to: routeName(route.pipeline_id, route.agent_id), now_on: routeName(task.pipeline_id, task.agent_id), returned_by_person: returned, rerouted, status: task.status }];
  });
}

export function lessonsOf(projectId: string, since: number): Lessons[] {
  const by = new Map<string, Lessons>();
  for (const change of skillChangesSince(projectId, since)) {
    const l = by.get(change.skill) ?? { skill: change.skill, changes: 0, by: [], tasks: [] };
    by.set(change.skill, l);
    l.changes += 1;
    if (!l.by.includes(change.actor)) l.by.push(change.actor);
    sample(l.tasks, change.task_id);
  }
  return [...by.values()];
}

export function toolUseOf(projectId: string, since: number): ToolUse[] {
  const by = new Map<string, ToolUse>();
  for (const row of toolUseSince(projectId, since)) {
    if (!row.tool) continue;
    const u = by.get(row.agent) ?? { agent: row.agent, calls: 0, tools: {} };
    by.set(row.agent, u);
    u.calls += row.calls;
    u.tools[row.tool] = row.calls;
  }
  return [...by.values()];
}

const EVENT_KINDS = [SIGNAL_EVENT_KINDS.review, SIGNAL_EVENT_KINDS.guardrail, SIGNAL_EVENT_KINDS.toolError];
export function signalsOf(projectId: string, days: number, now = Date.now()): Signals {
  const since = now - days * DAY_MS;
  const rows = eventsSince(projectId, since, EVENT_KINDS);
  const rejections = rejectionsOf(rows);
  return {
    project_id: projectId, days, since, tasks_worked: tasksStartedSince(projectId, since),
    steps: stepSignals(stepRowsSince(projectId, since)), rejections, refusals: refusalsOf(rows), tool_errors: toolErrorsOf(rows),
    tool_use: toolUseOf(projectId, since), spend: projectSpend(projectId, since), lessons: lessonsOf(projectId, since),
    routes_back: routesBack(routeEventsSince(projectId, since), rejections),
  };
}
