import { and, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { announce } from '../platform/bus.js';
import { announce as lifecycle } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { CHECK_STATES, NO_CHECKS, PULL_ORIGINS, PULL_STATES, REVIEW_STATES, type PullShown } from '../shapes/pulls.shared.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { getTask } from './tasks.js';
import { pullRequests, pullSeen, pullSync, type PullRequestRow, type PullSeenRow, type PullSyncRow } from './schema/index.js';

export type { PullRequestRow, PullSeenRow, PullSyncRow } from './schema/index.js';
export type PullFacts = Pick<PullRequestRow, 'host' | 'site' | 'repo' | 'number'> & Partial<Omit<PullRequestRow, 'id' | 'task_id' | 'origin' | 'synced'>>;
export type PullPlace = Pick<PullRequestRow, 'site' | 'repo'>;

const told = (taskIds: (string | null)[]) => {
  for (const id of new Set(taskIds)) { const task = id ? getTask(id) : undefined; if (task) announce({ type: 'task', task }); }
  announce({ type: 'pulls' });
};

const MOVES: (keyof PullRequestRow)[] = ['state', 'review', 'checks', 'comments', 'threads_open', 'mergeable', 'head_sha'];
const pullMoved = (had: PullRequestRow | undefined, now: PullRequestRow): boolean => !had || MOVES.some((key) => had[key] !== now[key]);
const pullChanged = (taskId: string, row: PullRequestRow): void => lifecycle('pullChanged', { taskId, number: row.number, state: row.state, review: row.review, checks: row.checks, comments: row.comments, threads: row.threads_open, mergeable: row.mergeable, head: row.head_sha });

export const getPull = (id: string): PullRequestRow | undefined => orm.select().from(pullRequests).where(eq(pullRequests.id, id)).get();
export const pullAt = (place: PullPlace, number: number): PullRequestRow | undefined =>
  orm.select().from(pullRequests).where(and(eq(pullRequests.site, place.site), eq(pullRequests.repo, place.repo), eq(pullRequests.number, number))).get();
export const pullsIn = (places: PullPlace[]): PullRequestRow[] => places.flatMap((place) =>
  orm.select().from(pullRequests).where(and(eq(pullRequests.site, place.site), eq(pullRequests.repo, place.repo))).orderBy(desc(pullRequests.host_updated)).all());
export const pullsOfTask = (taskId: string): PullRequestRow[] => orm.select().from(pullRequests).where(eq(pullRequests.task_id, taskId)).orderBy(desc(pullRequests.host_created)).all();
export const pullsOfTasks = (taskIds: string[]): PullRequestRow[] => (taskIds.length ? orm.select().from(pullRequests).where(inArray(pullRequests.task_id, taskIds)).all() : []);

export function keepPulls(rows: PullFacts[], synced: number): PullRequestRow[] {
  const kept = orm.transaction((tx) => rows.map((facts) => {
    const had = tx.select().from(pullRequests).where(and(eq(pullRequests.site, facts.site), eq(pullRequests.repo, facts.repo), eq(pullRequests.number, facts.number))).get();
    const saved = had
      ? tx.update(pullRequests).set({ ...facts, synced }).where(eq(pullRequests.id, had.id)).returning().get()
      : tx.insert(pullRequests).values({ ...facts, id: newId(), synced }).returning().get();
    if (!saved) throw new Error(`no pull request ${facts.repo}#${facts.number}`);
    return { had, saved };
  }));
  if (kept.length) told(kept.map(({ saved }) => saved.task_id));
  for (const { had, saved } of kept) if (saved.task_id && pullMoved(had, saved)) pullChanged(saved.task_id, saved);
  return kept.map(({ saved }) => saved);
}

type PullChange = Partial<Omit<PullRequestRow, 'id' | 'site' | 'repo' | 'number'>>;
export function changePull(id: string, change: PullChange): PullRequestRow | undefined {
  const had = getPull(id);
  if (!had || !Object.keys(change).length) return had;
  const saved = orm.update(pullRequests).set(change).where(eq(pullRequests.id, id)).returning().get();
  told([had.task_id, saved?.task_id ?? null]);
  return saved;
}

export function openedByStep(place: PullPlace & Pick<PullRequestRow, 'host' | 'number' | 'url' | 'head_ref' | 'title'> & Partial<Pick<PullRequestRow, 'head_repo'>>, taskId: string): PullRequestRow {
  const had = pullAt(place, place.number);
  if (had) return changePull(had.id, { task_id: taskId, origin: had.origin === 'taken' ? had.origin : 'step' }) ?? had;
  const made = orm.insert(pullRequests).values({ ...place, id: newId(), task_id: taskId, origin: 'step', state: 'open', host_created: Date.now(), host_updated: Date.now() }).returning().get();
  told([taskId]);
  return made;
}

export const syncOf = (place: PullPlace): PullSyncRow | undefined => orm.select().from(pullSync).where(and(eq(pullSync.site, place.site), eq(pullSync.repo, place.repo))).get();
export const listSyncs = (): PullSyncRow[] => orm.select().from(pullSync).all();
type SyncChange = Partial<Omit<PullSyncRow, 'site' | 'repo'>>;
export function noteSync(place: PullPlace, change: SyncChange, tell = false): void {
  orm.insert(pullSync).values({ ...place, ...change }).onConflictDoUpdate({ target: [pullSync.site, pullSync.repo], set: change }).run();
  if (tell) announce({ type: 'pulls' });
}

export const seenOf = (personId: string, pullIds: string[]): PullSeenRow[] => (pullIds.length ? orm.select().from(pullSeen).where(and(eq(pullSeen.person_id, personId), inArray(pullSeen.pull_id, pullIds))).all() : []);
export function markSeen(personId: string, row: Pick<PullRequestRow, 'id' | 'comments' | 'head_sha'>): void {
  const seen = { comments_seen: row.comments, checks_seen: row.head_sha, seen_at: Date.now() };
  orm.insert(pullSeen).values({ person_id: personId, pull_id: row.id, ...seen }).onConflictDoUpdate({ target: [pullSeen.person_id, pullSeen.pull_id], set: seen }).run();
  announce({ type: 'pulls' });
}

const names = z.array(z.string());
const counts = z.object({ passed: z.number(), failed: z.number(), running: z.number(), skipped: z.number() });
const among = <T extends string>(list: readonly T[], value: string, fallback: T): T => list.find((one) => one === value) ?? fallback;
export const shownPull = (row: PullRequestRow): PullShown => ({
  id: row.id, host: row.host, repo: row.repo, number: row.number, title: row.title, url: row.url, author: row.author, author_bot: row.author_bot === 1,
  state: among(PULL_STATES, row.state, 'open'), head_ref: row.head_ref, head_sha: row.head_sha, base_ref: row.base_ref, fork: !!row.head_repo && row.head_repo.toLowerCase() !== row.repo.toLowerCase(), can_modify: row.can_modify === 1,
  labels: readJson(row.labels, names, []), review: among(REVIEW_STATES, row.review, ''), review_requested: readJson(row.review_requested, names, []),
  checks: among(CHECK_STATES, row.checks, ''), checks_counts: readJson(row.checks_counts, counts, NO_CHECKS), comments: row.comments, threads_open: row.threads_open, mergeable: row.mergeable,
  additions: row.additions, deletions: row.deletions, files: row.files, task_id: row.task_id, origin: among(PULL_ORIGINS, row.origin, 'outside'), host_created: row.host_created, host_updated: row.host_updated,
});
