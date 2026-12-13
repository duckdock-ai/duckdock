import { and, count, desc, eq, gte, inArray, like, sql, type SQL } from 'drizzle-orm';
import './core.js';
import { orm } from './connection.js';
import { events, flowRuns, flowSteps, RUN_KIND, runs, skillChanges, tasks, type RunKind } from './schema/index.js';

const WORK_KINDS: RunKind[] = [RUN_KIND.work, RUN_KIND.review];

export const SIGNAL_EVENT_KINDS = { review: 'review', guardrail: 'guardrail', toolError: 'tool_error', tool: 'tool', system: 'system' } as const;
const ROUTE_MARK = '%"route"%';

export interface StepRow { flow_id: string; flow_name: string; task_id: string | null; name: string; kind: string; status: string; outcome: string | null; tries: number; tokens_in: number; tokens_out: number; note: string; part_of: string | null }
export const stepRowsSince = (projectId: string, since: number): StepRow[] => orm.select({
  flow_id: flowRuns.flow_id, flow_name: flowRuns.flow_name, task_id: flowRuns.task_id, name: flowSteps.name, kind: flowSteps.kind, status: flowSteps.status,
  outcome: flowSteps.outcome, tries: flowSteps.tries, tokens_in: flowSteps.tokens_in, tokens_out: flowSteps.tokens_out, note: flowSteps.note, part_of: flowSteps.part_of,
}).from(flowSteps).innerJoin(flowRuns, eq(flowRuns.id, flowSteps.run_id)).where(and(eq(flowRuns.project_id, projectId), gte(flowSteps.started, since))).orderBy(flowSteps.started).all();

export interface EventRow { task_id: string; title: string; kind: string; actor: string; text: string; detail: string; ts: number }
const eventRows = (projectId: string, since: number, which: SQL | undefined): EventRow[] => orm.select({
  task_id: events.task_id, title: tasks.title, kind: events.kind, actor: events.actor, text: events.text, detail: events.detail, ts: events.ts,
}).from(events).innerJoin(tasks, eq(tasks.id, events.task_id)).where(and(eq(tasks.project_id, projectId), gte(events.ts, since), which)).orderBy(events.id).all();
export const eventsSince = (projectId: string, since: number, kinds: string[]): EventRow[] => eventRows(projectId, since, inArray(events.kind, kinds));
export const routeEventsSince = (projectId: string, since: number): EventRow[] => eventRows(projectId, since, and(eq(events.kind, SIGNAL_EVENT_KINDS.system), like(events.detail, ROUTE_MARK)));

const TOOL_NAME = sql<string>`COALESCE(json_extract(${events.detail}, '$.tool'), '')`;
export interface ToolUseRow { agent: string; tool: string; calls: number }
export const toolUseSince = (projectId: string, since: number): ToolUseRow[] => orm.select({ agent: events.actor, tool: TOOL_NAME, calls: count() })
  .from(events).innerJoin(tasks, eq(tasks.id, events.task_id))
  .where(and(eq(tasks.project_id, projectId), gte(events.ts, since), eq(events.kind, SIGNAL_EVENT_KINDS.tool), sql`json_valid(${events.detail})`))
  .groupBy(events.actor, TOOL_NAME).orderBy(desc(count())).all();

export interface SkillChangeRow { skill: string; op: string; actor: string; task_id: string | null; why: string }
export const skillChangesSince = (projectId: string, since: number): SkillChangeRow[] => orm.select({ skill: skillChanges.skill, op: skillChanges.op, actor: skillChanges.actor, task_id: skillChanges.task_id, why: skillChanges.why })
  .from(skillChanges).where(and(eq(skillChanges.project_id, projectId), gte(skillChanges.created, since))).orderBy(skillChanges.id).all();

export interface TaskNow { id: string; title: string; status: string; pipeline_id: string | null; agent_id: string | null }
export const tasksNow = (ids: string[]): TaskNow[] => (ids.length ? orm.select({ id: tasks.id, title: tasks.title, status: tasks.status, pipeline_id: tasks.pipeline_id, agent_id: tasks.agent_id }).from(tasks).where(inArray(tasks.id, ids)).all() : []);

export const tasksStartedSince = (projectId: string, since: number): number => orm.select({ n: sql<number>`COUNT(DISTINCT ${runs.task_id})`.mapWith(Number) }).from(runs).where(and(eq(runs.project_id, projectId), gte(runs.started, since), inArray(runs.kind, WORK_KINDS))).get()?.n ?? 0;
export const lastRunOf = (projectId: string, kind: RunKind): number | null => orm.select({ at: sql<number | null>`MAX(${runs.started})` }).from(runs).where(and(eq(runs.project_id, projectId), eq(runs.kind, kind))).get()?.at ?? null;
