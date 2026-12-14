import { and, count, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { readJson } from '../platform/stored.js';
import { ANSWER_OUTCOMES, PROBLEM_KINDS, type PendingAnswer, type WatchProblem, type WatchShown } from '../shapes/pullWatch.shared.js';
import { getPull, shownPull } from './pulls.js';

const CONFLICTING = 'conflicting';
import { orm } from './connection.js';
import { getTask } from './tasks.js';
import { pullWatches, reviewKinds, type PullWatchRow } from './schema/index.js';

export type { PullWatchRow, ReviewKindRow } from './schema/index.js';

const problemShape = z.array(z.object({ key: z.string(), kind: z.enum(PROBLEM_KINDS), title: z.string(), pushes: z.number(), tried: z.array(z.string()), handed: z.string(), fixing: z.boolean().default(false) }));
const pendingShape = z.array(z.object({ thread: z.string(), reply: z.string(), outcome: z.enum(ANSWER_OUTCOMES).exclude(['person']), kind: z.string(), from_sha: z.string() }));
const namesShape = z.array(z.string());

export const watchProblems = (row: Pick<PullWatchRow, 'problems'>): WatchProblem[] => readJson(row.problems, problemShape, []);
export const watchPending = (row: Pick<PullWatchRow, 'pending'>): PendingAnswer[] => readJson(row.pending, pendingShape, []);
export const watchReacted = (row: Pick<PullWatchRow, 'reacted'>): string[] => readJson(row.reacted, namesShape, []);

const told = (taskId: string) => { const task = getTask(taskId); if (task) announce({ type: 'task', task }); announce({ type: 'pulls' }); };

export const watchOf = (taskId: string): PullWatchRow | undefined => orm.select().from(pullWatches).where(eq(pullWatches.task_id, taskId)).get();
export const liveWatchOf = (taskId: string): PullWatchRow | undefined => { const row = watchOf(taskId); return row && row.ended === null ? row : undefined; };
export const liveWatches = (): PullWatchRow[] => orm.select().from(pullWatches).where(isNull(pullWatches.ended)).all();
export const watchesOfPulls = (pullIds: string[]): PullWatchRow[] => (pullIds.length ? orm.select().from(pullWatches).where(inArray(pullWatches.pull_id, pullIds)).all() : []);

export function startWatch(taskId: string, pullId: string, until: number): PullWatchRow {
  const fresh = { pull_id: pullId, started: Date.now(), until, ended: null, ended_why: '', stop: 0, checks_etag: '', checks_sha: '', base_etag: '', allow_sha: '', problems: '[]', pending: '[]', reacted: '[]' };
  const row = orm.insert(pullWatches).values({ task_id: taskId, ...fresh }).onConflictDoUpdate({ target: pullWatches.task_id, set: fresh }).returning().get();
  told(taskId);
  return row;
}

export type WatchChange = Partial<Omit<PullWatchRow, 'task_id' | 'problems' | 'pending' | 'reacted'>> & { problems?: WatchProblem[]; pending?: PendingAnswer[]; reacted?: string[] };
export function changeWatch(taskId: string, change: WatchChange): PullWatchRow | undefined {
  const { problems, pending, reacted, ...rest } = change;
  const set = { ...rest, ...(problems ? { problems: JSON.stringify(problems) } : {}), ...(pending ? { pending: JSON.stringify(pending) } : {}), ...(reacted ? { reacted: JSON.stringify(reacted) } : {}) };
  if (!Object.keys(set).length) return watchOf(taskId);
  const row = orm.update(pullWatches).set(set).where(eq(pullWatches.task_id, taskId)).returning().get();
  told(taskId);
  return row;
}

export function noteReviewKind(row: { project_id: string; kind: string; pull_id: string; sample: string }): number {
  orm.insert(reviewKinds).values({ ...row, ts: Date.now() }).onConflictDoNothing().run();
  return orm.select({ n: count() }).from(reviewKinds).where(and(eq(reviewKinds.project_id, row.project_id), eq(reviewKinds.kind, row.kind))).get()?.n ?? 0;
}
export const reviewKindSamples = (projectId: string, kind: string): string[] =>
  orm.select().from(reviewKinds).where(and(eq(reviewKinds.project_id, projectId), eq(reviewKinds.kind, kind))).all().map((one) => one.sample);

export function shownWatch(taskId: string): WatchShown | null {
  const watch = watchOf(taskId);
  const pull = watch ? getPull(watch.pull_id) : undefined;
  if (!watch || !pull) return null;
  const shown = shownPull(pull);
  const handed = watchProblems(watch).filter((one) => one.handed);
  const conflicting = shown.mergeable === CONFLICTING;
  return {
    pull_id: pull.id, number: pull.number, url: pull.url, until: watch.until, ended: watch.ended, ended_why: watch.ended_why, checks: shown.checks, checks_counts: shown.checks_counts,
    threads_open: shown.threads_open, conflicting, handed, green: shown.checks === 'passing' && !shown.threads_open && !conflicting && !handed.length, waits_for_word: handed.some((one) => one.kind === 'files'),
  };
}
