import { and, count, desc, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import './core.js';
import { orm } from './connection.js';
import { decisions, evidence, events, flowRuns, flowSteps, improvements, memory, notices, runs, skillChanges, tasks, type RunKind } from './schema/index.js';

export interface Window { since: number; until: number }
const within = (column: SQLiteColumn, w: Window) => and(gte(column, w.since), lt(column, w.until));
const inProject = (column: SQLiteColumn, projectId: string | undefined) => (projectId ? eq(column, projectId) : undefined);

export interface DoneRow { id: string; project_id: string; title: string; created: number; updated: number; delivered: string; author: string }
export const doneSince = (since: number, projectId?: string): DoneRow[] => orm.select({ id: tasks.id, project_id: tasks.project_id, title: tasks.title, created: tasks.created, updated: tasks.updated, delivered: tasks.delivered, author: tasks.author })
  .from(tasks).where(and(eq(tasks.status, 'done'), gte(tasks.updated, since), inProject(tasks.project_id, projectId))).all();

export interface TaskMoment { task_id: string; at: number }
export const runsDoneOf = (ids: string[]): TaskMoment[] => (ids.length ? orm.select({ task_id: sql<string>`${flowRuns.task_id}`, at: sql<number>`MAX(${flowRuns.ended})`.mapWith(Number) })
  .from(flowRuns).where(and(inArray(flowRuns.task_id, ids), eq(flowRuns.status, 'done'), isNotNull(flowRuns.ended))).groupBy(flowRuns.task_id).all() : []);

export interface TaskEventRow { task_id: string; kind: string; actor: string; text: string; detail: string; ts: number }
export const eventsOfTasks = (ids: string[], kinds: string[]): TaskEventRow[] => (ids.length ? orm.select({ task_id: events.task_id, kind: events.kind, actor: events.actor, text: events.text, detail: events.detail, ts: events.ts })
  .from(events).where(and(inArray(events.task_id, ids), inArray(events.kind, kinds))).orderBy(events.id).all() : []);

export interface ProjectEventRow extends TaskEventRow { project_id: string; title: string }
export const eventsWithin = (w: Window, kinds: string[], projectId?: string): ProjectEventRow[] => orm.select({ task_id: events.task_id, project_id: tasks.project_id, title: tasks.title, kind: events.kind, actor: events.actor, text: events.text, detail: events.detail, ts: events.ts })
  .from(events).innerJoin(tasks, eq(tasks.id, events.task_id)).where(and(within(events.ts, w), inArray(events.kind, kinds), inProject(tasks.project_id, projectId))).orderBy(events.id).all();

export interface StepEndRow { task_id: string; project_id: string; title: string; name: string; kind: string; status: string; outcome: string | null; note: string; ended: number; tokens: number }
export const stepsEndedWithin = (w: Window, projectId?: string): StepEndRow[] => orm.select({
  task_id: tasks.id, project_id: flowRuns.project_id, title: tasks.title, name: flowSteps.name, kind: flowSteps.kind, status: flowSteps.status, outcome: flowSteps.outcome, note: flowSteps.note,
  ended: sql<number>`${flowSteps.ended}`.mapWith(Number), tokens: sql<number>`${flowSteps.tokens_in} - ${flowSteps.cache_read} + ${flowSteps.tokens_out}`.mapWith(Number),
}).from(flowSteps).innerJoin(flowRuns, eq(flowRuns.id, flowSteps.run_id)).innerJoin(tasks, eq(tasks.id, flowRuns.task_id))
  .where(and(within(flowSteps.ended, w), inProject(flowRuns.project_id, projectId))).orderBy(flowSteps.ended).all();

export interface TokenRow { project_id: string; kind: RunKind; agent: string; tokens: number; cached: number; runs: number }
const COUNTED = sql<number>`${runs.tokens_in} - ${runs.cache_read} + ${runs.tokens_out}`;
const TOKENS = sql<number>`COALESCE(SUM(${COUNTED}), 0)`.mapWith(Number);
const CACHED = sql<number>`COALESCE(SUM(${runs.cache_read}), 0)`.mapWith(Number);
export const tokensWithin = (w: Window, projectId?: string): TokenRow[] => orm.select({ project_id: runs.project_id, kind: runs.kind, agent: runs.agent_name, tokens: TOKENS, cached: CACHED, runs: count() })
  .from(runs).where(and(within(runs.started, w), inProject(runs.project_id, projectId))).groupBy(runs.project_id, runs.kind, runs.agent_name).orderBy(desc(TOKENS)).all();

export const tokenTimesWithin = (w: Window, projectId?: string): { started: number; tokens: number; cached: number }[] => orm.select({ started: runs.started, tokens: COUNTED.mapWith(Number), cached: sql<number>`${runs.cache_read}`.mapWith(Number) })
  .from(runs).where(and(within(runs.started, w), inProject(runs.project_id, projectId))).all();

export interface NoticeMoment { task_id: string | null; project_id: string; title: string; text: string; created: number }
export const noticesWithin = (w: Window, kind: string, projectId?: string): NoticeMoment[] => orm.select({ task_id: notices.task_id, project_id: notices.project_id, title: notices.title, text: notices.text, created: notices.created })
  .from(notices).where(and(within(notices.created, w), eq(notices.kind, kind), inProject(notices.project_id, projectId))).orderBy(notices.created).all();

export interface LessonRow { skill: string; op: string; task_id: string | null; why: string; created: number }
export const lessonsWithin = (w: Window, projectId?: string): LessonRow[] => orm.select({ skill: skillChanges.skill, op: skillChanges.op, task_id: skillChanges.task_id, why: skillChanges.why, created: skillChanges.created })
  .from(skillChanges).where(and(within(skillChanges.created, w), inProject(skillChanges.project_id, projectId))).orderBy(skillChanges.created).all();

export interface DecisionRow { id: string; title: string; task_id: string | null; created: number }
export const decisionsWithin = (w: Window, projectId?: string): DecisionRow[] => orm.select({ id: memory.id, title: memory.title, task_id: memory.task_id, created: memory.created })
  .from(memory).where(and(within(memory.created, w), eq(memory.kind, 'decision'), inProject(memory.project_id, projectId))).orderBy(memory.created).all();

export interface ImprovementRow { id: string; title: string; kind: string; status: string; created: number; decided: number | null }
export const improvementsTouchedWithin = (w: Window, projectId?: string): ImprovementRow[] => orm.select({ id: improvements.id, title: improvements.title, kind: improvements.kind, status: improvements.status, created: improvements.created, decided: improvements.decided })
  .from(improvements).where(and(sql`(${improvements.created} >= ${w.since} AND ${improvements.created} < ${w.until}) OR (${improvements.decided} >= ${w.since} AND ${improvements.decided} < ${w.until})`, inProject(improvements.project_id, projectId))).all();
export const openImprovements = (projectId?: string): number => orm.select({ n: count() }).from(improvements).where(and(eq(improvements.status, 'open'), inProject(improvements.project_id, projectId))).get()?.n ?? 0;

export const tasksTouchedSince = (since: number, projectId?: string): string[] => {
  const touched = orm.select({ id: tasks.id }).from(tasks).where(and(gte(tasks.updated, since), inProject(tasks.project_id, projectId))).all();
  const decided = orm.selectDistinct({ id: decisions.task_id }).from(decisions).where(and(gte(decisions.ts, since), inProject(decisions.project_id, projectId))).all();
  return [...new Set([...touched, ...decided].map((row) => row.id))];
};
export interface ScoredStep { flow_name: string; performer: string; status: string; outcome: string | null; ended: number | null; started: number }
export const stepsOfTask = (taskId: string): ScoredStep[] => orm.select({ flow_name: flowRuns.flow_name, performer: flowSteps.performer, status: flowSteps.status, outcome: flowSteps.outcome, ended: flowSteps.ended, started: flowSteps.started })
  .from(flowSteps).innerJoin(flowRuns, eq(flowRuns.id, flowSteps.run_id)).where(eq(flowRuns.task_id, taskId)).orderBy(flowSteps.started, flowRuns.started, flowSteps.seq).all();
export const failedChecksOf = (taskId: string): number => orm.select({ n: count() }).from(evidence).where(and(eq(evidence.task_id, taskId), eq(evidence.status, 'failed'))).get()?.n ?? 0;
