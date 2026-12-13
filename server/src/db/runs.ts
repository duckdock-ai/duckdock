import { and, count, desc, eq, gt, gte, ne, sql } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { m } from '../platform/i18n.js';
import './core.js';
import { orm } from './connection.js';
import { setTask } from './tasks.js';
import { events, runs, tasks, type Task, type TaskEvent } from './schema/index.js';

const SUM_IN = sql<number>`COALESCE(SUM(${runs.tokens_in}), 0)`.mapWith(Number);
const SUM_OUT = sql<number>`COALESCE(SUM(${runs.tokens_out}), 0)`.mapWith(Number);
const COUNT = count();
const BY_TOKENS = desc(sql`${SUM_IN} + ${SUM_OUT}`);
export const listEvents = (taskId: string): TaskEvent[] => orm.select().from(events).where(eq(events.task_id, taskId)).orderBy(events.id).all();
export function addEvent(taskId: string, kind: string, actor: string, text: string, more: { runId?: string | null; detail?: string } = {}) {
  const runId = more.runId ?? null;
  const detail = more.detail ?? '';
  const event = orm.insert(events).values({ task_id: taskId, run_id: runId, ts: Date.now(), kind, actor, text, detail }).returning().get();
  announce({ type: 'event', event });
  return event;
}
export function setEventDetail(id: number, detail: string) {
  const event = orm.update(events).set({ detail }).where(eq(events.id, id)).returning().get();
  if (event) announce({ type: 'event', event });
}

export { RUN_KIND, type RunKind } from './schema/index.js';
import type { RunKind } from './schema/index.js';
export interface RunStart { id: string; kind: RunKind; projectId: string; taskId?: string; agent: string; runtime: string; connectionId: string | null; person?: string | undefined }
export function startRunRow(r: RunStart) {
  const author = r.person ?? (r.taskId ? orm.select({ author: tasks.author }).from(tasks).where(eq(tasks.id, r.taskId)).get()?.author : undefined) ?? '';
  orm.insert(runs).values({ id: r.id, task_id: r.taskId ?? '', agent_name: r.agent, runtime: r.runtime, status: 'running', started: Date.now(), ended: null, connection_id: r.connectionId, kind: r.kind, project_id: r.projectId, person_id: author }).run();
}
export function setRunContext(id: string, context: string): void { orm.update(runs).set({ context }).where(eq(runs.id, id)).run(); }
export function startingContexts(): { kind: RunKind; agent_name: string; started: number; context: string }[] {
  const latest = orm.select({ kind: runs.kind, started: sql<number>`MAX(${runs.started})`.mapWith(Number).as("latest_started") }).from(runs).where(ne(runs.context, '')).groupBy(runs.kind).as('latest');
  return orm.select({ kind: runs.kind, agent_name: runs.agent_name, started: runs.started, context: runs.context }).from(runs).innerJoin(latest, and(eq(runs.kind, latest.kind), eq(runs.started, latest.started))).all();
}
export function markRunReviewable(id: string): void { orm.update(runs).set({ reviewable: 1 }).where(eq(runs.id, id)).run(); }
export const reviewableRun = (taskId: string): { agent_name: string; connection_id: string | null } | undefined => orm.select({ agent_name: runs.agent_name, connection_id: runs.connection_id }).from(runs).where(and(eq(runs.task_id, taskId), eq(runs.reviewable, 1))).orderBy(desc(runs.started)).limit(1).get();
export interface Spent { tokens_in: number; tokens_out: number; cache_read?: number; cache_write?: number }
export const NOTHING_SPENT: Spent = { tokens_in: 0, tokens_out: 0 };
export function endRunRow(id: string, status: string, spent: Spent) {
  orm.update(runs).set({ status, ended: Date.now(), tokens_in: spent.tokens_in, tokens_out: spent.tokens_out, cache_read: spent.cache_read ?? 0, cache_write: spent.cache_write ?? 0 }).where(eq(runs.id, id)).run();
}
export interface AgentSpend extends Spent { project_id: string; agent_name: string; runs: number }
export function spendToday(): AgentSpend[] {
  const midnight = new Date().setHours(0, 0, 0, 0);
  return orm.select({ project_id: runs.project_id, agent_name: runs.agent_name, runs: COUNT, tokens_in: SUM_IN, tokens_out: SUM_OUT }).from(runs).where(and(gte(runs.started, midnight), gt(sql`length(${runs.project_id})`, 0))).groupBy(runs.project_id, runs.agent_name).orderBy(BY_TOKENS).all();
}
export interface KindSpend extends Spent { kind: RunKind; runs: number }
const byKind = (where: ReturnType<typeof and>): KindSpend[] => orm.select({ kind: runs.kind, runs: COUNT, tokens_in: SUM_IN, tokens_out: SUM_OUT }).from(runs).where(where).groupBy(runs.kind).orderBy(BY_TOKENS).all();
export const finishedRunsSince = (taskId: string, kind: RunKind, since: number): number => orm.select({ n: COUNT }).from(runs).where(and(eq(runs.task_id, taskId), eq(runs.kind, kind), eq(runs.status, 'ok'), gte(runs.started, since))).get()?.n ?? 0;
export const runsSince = (taskId: string, kind: RunKind, since: number): number => orm.select({ n: COUNT }).from(runs).where(and(eq(runs.task_id, taskId), eq(runs.kind, kind), gte(runs.started, since))).get()?.n ?? 0;
export const taskSpend = (taskId: string): KindSpend[] => byKind(and(eq(runs.task_id, taskId)));
export const projectSpend = (projectId: string, since: number): KindSpend[] => byKind(and(eq(runs.project_id, projectId), gte(runs.started, since)));
export interface PersonSpend { person_id: string; tokens: number; runs: number }
const SUM_ALL = sql<number>`COALESCE(SUM(${runs.tokens_in} + ${runs.tokens_out}), 0)`.mapWith(Number);
export const spendByPerson = (since: number): PersonSpend[] => orm.select({ person_id: runs.person_id, runs: COUNT, tokens: SUM_ALL }).from(runs).where(gte(runs.started, since)).groupBy(runs.person_id).having(gt(SUM_ALL, 0)).orderBy(desc(SUM_ALL)).all();
export const projectSpentSince = (projectId: string, since: number): number => orm.select({ tokens: SUM_ALL }).from(runs).where(and(eq(runs.project_id, projectId), gte(runs.started, since))).get()?.tokens ?? 0;
const MAX_RESUMES = 3;
export function recoverInterrupted() {
  const stuck: Task[] = orm.select().from(tasks).where(eq(tasks.status, 'running')).all();
  orm.update(runs).set({ status: 'interrupted', ended: Date.now() }).where(eq(runs.status, 'running')).run();
  for (const t of stuck) {
    const cuts = orm.select({ n: COUNT }).from(runs).where(and(eq(runs.task_id, t.id), eq(runs.status, 'interrupted'))).get()?.n ?? 0;
    if (cuts >= MAX_RESUMES) {
      setTask(t.id, { status: 'blocked', activity: '' });
      addEvent(t.id, 'system', 'dock', m().serverRestarted);
    } else {
      setTask(t.id, { status: 'ready', activity: '', pending_input: [t.pending_input, m().resumeAfterRestart].filter(Boolean).join('\n\n') }, false);
      addEvent(t.id, 'system', 'dock', m().resumedAfterRestart);
    }
  }
}

export interface CacheUse { kind: string; runs: number; tokens_in: number; cache_read: number; cache_write: number }
export const cacheUseSince = (since: number): CacheUse[] => orm.select({ kind: runs.kind, runs: COUNT, tokens_in: SUM_IN, cache_read: sql<number>`COALESCE(SUM(${runs.cache_read}), 0)`.mapWith(Number), cache_write: sql<number>`COALESCE(SUM(${runs.cache_write}), 0)`.mapWith(Number) }).from(runs).where(and(gte(runs.started, since), gt(runs.tokens_in, 0))).groupBy(runs.kind).orderBy(desc(SUM_IN)).all();
