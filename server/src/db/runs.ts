import { redacted } from '../platform/redact.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { and, count, desc, eq, gt, gte, ne, sql } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import './core.js';
import { orm } from './connection.js';
import { getTask, setTask } from './tasks.js';
import { addSpent } from '../shapes/tokens.shared.js';
import { midnight, weekAgo } from '../platform/days.js';
import { RUN_KIND, events, prompts, runs, tasks, type TaskEvent } from './schema/index.js';
import { createHash } from 'node:crypto';

const SUM_IN = sql<number>`COALESCE(SUM(${runs.tokens_in}), 0)`.mapWith(Number);
const SUM_OUT = sql<number>`COALESCE(SUM(${runs.tokens_out}), 0)`.mapWith(Number);
const SUM_READ = sql<number>`COALESCE(SUM(${runs.cache_read}), 0)`.mapWith(Number);
const SUM_WRITE = sql<number>`COALESCE(SUM(${runs.cache_write}), 0)`.mapWith(Number);
const SUM_HOUR = sql<number>`COALESCE(SUM(${runs.cache_write_hour}), 0)`.mapWith(Number);
export const SUM_WEIGHTED = sql<number>`COALESCE(SUM(${runs.weighted}), 0)`.mapWith(Number);
const SPENT = { tokens_in: SUM_IN, tokens_out: SUM_OUT, cache_read: SUM_READ, cache_write: SUM_WRITE, cache_write_hour: SUM_HOUR, weighted: SUM_WEIGHTED };
const COUNT = count();
const BY_TOKENS = desc(sql`${SUM_IN} - ${SUM_READ} + ${SUM_OUT}`);
export const listEvents = (taskId: string): TaskEvent[] => orm.select().from(events).where(eq(events.task_id, taskId)).orderBy(events.id).all();
export function setEventDetail(id: number, detail: string, text?: string) {
  const event = orm.update(events).set({ detail: redacted(detail), ...(text === undefined ? {} : { text: redacted(text) }) }).where(eq(events.id, id)).returning().get();
  if (event) announce({ type: 'event', event });
}

export { BACKGROUND_KINDS, BACKGROUND_LINE, RUN_KIND, type RunKind } from './schema/index.js';
import type { RunKind } from './schema/index.js';

export const RESUME_AFTER_RESTART = 'Your previous run was cut short by a server restart. First check the state of the working copy (git status, what is already done), then continue the task from where you stopped. Do not start over.';
export interface RunStart { id: string; kind: RunKind; projectId: string; taskId?: string; agent: string; runtime: string; model: string; connectionId: string | null; person?: string | undefined }
export function startRunRow(r: RunStart) {
  const author = r.person ?? (r.taskId ? orm.select({ author: tasks.author }).from(tasks).where(eq(tasks.id, r.taskId)).get()?.author : undefined) ?? '';
  orm.insert(runs).values({ id: r.id, task_id: r.taskId ?? '', agent_name: r.agent, runtime: r.runtime, status: 'running', started: Date.now(), ended: null, connection_id: r.connectionId, model: r.model, kind: r.kind, project_id: r.projectId, person_id: author }).run();
}
export interface RunningWork { tasks: { id: string; title: string }[]; lead_turns: number }
export function runningWork(): RunningWork {
  const working = orm.selectDistinct({ id: tasks.id, title: tasks.title }).from(runs).innerJoin(tasks, eq(tasks.id, runs.task_id)).where(eq(runs.status, 'running')).all();
  const lead = orm.select({ n: COUNT }).from(runs).where(and(eq(runs.status, 'running'), eq(runs.kind, RUN_KIND.lead))).get()?.n ?? 0;
  return { tasks: working, lead_turns: lead };
}
export function setRunContext(id: string, context: string): void { orm.update(runs).set({ context }).where(eq(runs.id, id)).run(); }
export function startingContexts(): { kind: RunKind; agent_name: string; started: number; context: string }[] {
  const latest = orm.select({ kind: runs.kind, started: sql<number>`MAX(${runs.started})`.mapWith(Number).as("latest_started") }).from(runs).where(ne(runs.context, '')).groupBy(runs.kind).as('latest');
  return orm.select({ kind: runs.kind, agent_name: runs.agent_name, started: runs.started, context: runs.context }).from(runs).innerJoin(latest, and(eq(runs.kind, latest.kind), eq(runs.started, latest.started))).all();
}
export function markRunReviewable(id: string): void { orm.update(runs).set({ reviewable: 1 }).where(eq(runs.id, id)).run(); }
export const reviewableRun = (taskId: string): { agent_name: string; runtime: string; connection_id: string | null } | undefined => orm.select({ agent_name: runs.agent_name, runtime: runs.runtime, connection_id: runs.connection_id }).from(runs).where(and(eq(runs.task_id, taskId), eq(runs.reviewable, 1))).orderBy(desc(runs.started)).limit(1).get();
export interface Spent { tokens_in: number; tokens_out: number; cache_read?: number; cache_write?: number; cache_write_hour?: number; weighted?: number }
export const NOTHING_SPENT: Spent = { tokens_in: 0, tokens_out: 0 };
const spentColumns = (spent: Spent) => ({ tokens_in: spent.tokens_in, tokens_out: spent.tokens_out, cache_read: spent.cache_read ?? 0, cache_write: spent.cache_write ?? 0, cache_write_hour: spent.cache_write_hour ?? 0, weighted: spent.weighted ?? 0 });
export function setRunSpent(id: string, spent: Spent) {
  orm.update(runs).set(spentColumns(spent)).where(eq(runs.id, id)).run();
}
const runDetails = z.record(z.string(), z.number());
export type RunDetails = z.infer<typeof runDetails>;
export const runDetailsOf = (row: { details: string }): RunDetails => readJson(row.details, runDetails, {});
export function countRunDetail(id: string, key: string, by = 1) {
  const row = orm.select({ details: runs.details }).from(runs).where(eq(runs.id, id)).get();
  if (!row) return;
  const details = runDetailsOf(row);
  orm.update(runs).set({ details: JSON.stringify({ ...details, [key]: (details[key] ?? 0) + by }) }).where(eq(runs.id, id)).run();
}
export function setRunPrompt(id: string, text: string): string {
  const hash = createHash('sha256').update(text).digest('hex');
  orm.insert(prompts).values({ hash, text, created: Date.now() }).onConflictDoNothing().run();
  orm.update(runs).set({ prompt_hash: hash }).where(eq(runs.id, id)).run();
  return hash;
}
export const promptText = (hash: string): string | undefined => orm.select({ text: prompts.text }).from(prompts).where(eq(prompts.hash, hash)).get()?.text;
export function setRunModel(id: string, model: string) {
  if (model) orm.update(runs).set({ model }).where(eq(runs.id, id)).run();
}
export const RUN_ERROR_CHARS = 2000;
export interface RunFailed { failure: string; error: string; fingerprint: string | null }
export function endRunRow(id: string, status: string, spent: Spent, model = '', failed: RunFailed | null = null) {
  const failure = failed ? { failure: failed.failure, error: redacted(failed.error).slice(0, RUN_ERROR_CHARS), fingerprint: failed.fingerprint } : {};
  orm.update(runs).set({ status, ended: Date.now(), ...spentColumns(spent), ...(model ? { model } : {}), ...failure }).where(eq(runs.id, id)).run();
}
export const lastEndedRun = (taskId: string): RunRow | undefined => orm.select().from(runs).where(and(eq(runs.task_id, taskId), sql`${runs.ended} IS NOT NULL`)).orderBy(desc(runs.ended)).limit(1).get();
export const firstRunStart = (taskId: string): number | undefined => orm.select({ started: runs.started }).from(runs).where(eq(runs.task_id, taskId)).orderBy(runs.started).limit(1).get()?.started;
export function tasksFailedWith(fingerprint: string, since: number): string[] {
  const rows = orm.selectDistinct({ task: runs.task_id }).from(runs).where(and(eq(runs.fingerprint, fingerprint), gte(runs.ended, since))).all();
  return rows.map((row) => row.task).filter((taskId) => lastEndedRun(taskId)?.fingerprint === fingerprint);
}
export function addTaskSpent(taskId: string, spent: Spent) {
  const task = getTask(taskId);
  if (task) setTask(taskId, addSpent(task, spent), false);
}
export interface AgentSpend extends Spent { project_id: string; agent_name: string; runs: number }
export function spendToday(): AgentSpend[] {
  const midnight = new Date().setHours(0, 0, 0, 0);
  return orm.select({ project_id: runs.project_id, agent_name: runs.agent_name, runs: COUNT, ...SPENT }).from(runs).where(and(gte(runs.started, midnight), gt(sql`length(${runs.project_id})`, 0))).groupBy(runs.project_id, runs.agent_name).orderBy(BY_TOKENS).all();
}
export interface KindSpend extends Spent { kind: RunKind; runs: number }
const byKind = (where: ReturnType<typeof and>): KindSpend[] => orm.select({ kind: runs.kind, runs: COUNT, ...SPENT }).from(runs).where(where).groupBy(runs.kind).orderBy(BY_TOKENS).all();
export const finishedRunsSince = (taskId: string, kind: RunKind, since: number): number => orm.select({ n: COUNT }).from(runs).where(and(eq(runs.task_id, taskId), eq(runs.kind, kind), eq(runs.status, 'ok'), gte(runs.started, since))).get()?.n ?? 0;
export const runsSince = (taskId: string, kind: RunKind, since: number): number => orm.select({ n: COUNT }).from(runs).where(and(eq(runs.task_id, taskId), eq(runs.kind, kind), gte(runs.started, since))).get()?.n ?? 0;
export const taskSpend = (taskId: string): KindSpend[] => byKind(and(eq(runs.task_id, taskId)));
export const projectSpend = (projectId: string, since: number): KindSpend[] => byKind(and(eq(runs.project_id, projectId), gte(runs.started, since)));
export interface ModelSpend extends Spent { model: string; runs: number }
export const projectSpendByModel = (projectId: string, since: number): ModelSpend[] => orm.select({ model: runs.model, runs: COUNT, ...SPENT }).from(runs).where(and(eq(runs.project_id, projectId), gte(runs.started, since))).groupBy(runs.model).orderBy(desc(SUM_WEIGHTED)).all();
export type RunRow = typeof runs.$inferSelect;
export const runRowsOf = (taskId: string): RunRow[] => orm.select().from(runs).where(eq(runs.task_id, taskId)).orderBy(runs.started, sql`rowid`).all();
export interface PersonSpend { person_id: string; tokens: number; cached: number; runs: number }
const SUM_ALL = sql<number>`COALESCE(SUM(${runs.tokens_in} + ${runs.tokens_out}), 0)`.mapWith(Number);
const SUM_COUNTED = sql<number>`COALESCE(SUM(${runs.tokens_in} - ${runs.cache_read} + ${runs.tokens_out}), 0)`.mapWith(Number);
export const spendByPerson = (since: number): PersonSpend[] => orm.select({ person_id: runs.person_id, runs: COUNT, tokens: SUM_COUNTED, cached: SUM_READ }).from(runs).where(gte(runs.started, since)).groupBy(runs.person_id).having(gt(SUM_ALL, 0)).orderBy(desc(SUM_COUNTED)).all();
export const taskSpentWeighted = (taskId: string): number => orm.select({ tokens: SUM_WEIGHTED }).from(runs).where(eq(runs.task_id, taskId)).get()?.tokens ?? 0;
export const projectSpentSince = (projectId: string, since: number): number => orm.select({ tokens: SUM_WEIGHTED }).from(runs).where(and(eq(runs.project_id, projectId), gte(runs.started, since))).get()?.tokens ?? 0;
type Budgeted = { id: string; daily_budget_tokens: number; weekly_budget_tokens: number };
export const dailyBudgetSpent = (project: Budgeted): boolean => project.daily_budget_tokens > 0 && projectSpentSince(project.id, midnight()) >= project.daily_budget_tokens;
export const weeklyBudgetSpent = (project: Budgeted): boolean => project.weekly_budget_tokens > 0 && projectSpentSince(project.id, weekAgo()) >= project.weekly_budget_tokens;
export function markRunsInterrupted(): void {
  orm.update(runs).set({ status: 'interrupted', ended: Date.now() }).where(eq(runs.status, 'running')).run();
}

export interface CacheUse { kind: string; runs: number; tokens_in: number; cache_read: number; cache_write: number }
export const cacheUseSince = (since: number): CacheUse[] => orm.select({ kind: runs.kind, runs: COUNT, tokens_in: SUM_IN, cache_read: SUM_READ, cache_write: SUM_WRITE }).from(runs).where(and(gte(runs.started, since), gt(runs.tokens_in, 0))).groupBy(runs.kind).orderBy(desc(SUM_IN)).all();
