import type { PullRequestRow, Task } from '../db.js';
import { pushToPull } from '../flows/hosting.js';
import { asDuckDock, git, gitWith } from '../platform/gitRun.js';
import { NO_ACCESS, remoteAccess } from '../services/hostAccess.js';
import type { ProblemKind } from '../shapes/pullWatch.shared.js';
import type { HostConnection, PullRead } from './github.js';
import { allCheckRuns } from './githubChecks.js';
import { failedRun, jobLog, permissionOf, reviewThreads, type CheckRun, type ReviewThread, type ThreadComment } from './githubWatch.js';
import { flakyCause, protectedOf, reasonFor, type WatchLimits } from './watchLimits.js';

const WRITERS = ['admin', 'maintain', 'write'];
const COMMENT_CHARS = 2048;
const CONFLICTED = ['diff', '--name-only', '--diff-filter=U'];
const DIRTY = 'dirty';

export interface Found { key: string; sign: string; kind: ProblemKind; title: string; detail: string; person: string; flaky: string; settled?: string; run?: CheckRun; thread?: string; files?: string[] }
export interface Seen { c: HostConnection; me: string; pull: PullRequestRow; fresh: PullRead; limits: WatchLimits; reacted: string[] }

const PASSED = 'success';
export interface ChecksRead { found: Found[]; passed: string[] }
export async function failedChecks(seen: Seen): Promise<ChecksRead> {
  const { c, pull, fresh, limits, reacted } = seen;
  const runs = await allCheckRuns(c, pull.repo, fresh.head.sha).catch(() => []);
  const found: Found[] = [];
  for (const run of runs.filter(failedRun)) {
    const sign = `check:${run.name}@${fresh.head.sha}`;
    if (reacted.includes(sign)) continue;
    const log = await jobLog(c, pull.repo, run);
    found.push({ key: `check:${run.name}`, sign, kind: 'check', title: run.name, detail: log, person: reasonFor(run.name, 'check', limits), flaky: flakyCause(log, limits), run });
  }
  return { found, passed: runs.filter((run) => run.conclusion === PASSED).map((run) => `check:${run.name}`) };
}

const said = (comment: ThreadComment): string => `@${comment.author?.login ?? '?'}: ${comment.body.trim().slice(0, COMMENT_CHARS)}`;
function sinceMine(thread: ReviewThread, me: string): ThreadComment[] {
  const comments = thread.comments.nodes;
  const mine = comments.findLastIndex((one) => one.author?.login === me);
  return comments.slice(mine + 1);
}

export async function openThreads(seen: Seen): Promise<Found[]> {
  const { c, me, pull, limits, reacted } = seen;
  const threads = (await reviewThreads(c, pull.repo, pull.number)) ?? [];
  const writers = new Map<string, boolean>();
  const writes = async (login: string): Promise<boolean> => {
    if (!writers.has(login)) writers.set(login, WRITERS.includes(await permissionOf(c, pull.repo, login)));
    return writers.get(login) === true;
  };
  const found: Found[] = [];
  for (const thread of threads.filter((one) => !one.isResolved)) {
    const fresh = sinceMine(thread, me);
    const last = fresh.at(-1);
    const sign = `thread:${thread.id}@${last?.databaseId ?? ''}`;
    if (!last?.author || reacted.includes(sign)) continue;
    const text = fresh.map(said).join('\n\n');
    const person = reasonFor(text, 'comment', limits);
    if (!person && !(await writes(last.author.login))) continue;
    const place = thread.path ? `${thread.path}${thread.line ? `:${thread.line}` : ''}` : '';
    found.push({ key: `thread:${thread.id}`, sign, kind: 'thread', title: place || thread.id, detail: text, person, flaky: '', thread: thread.id });
  }
  return found;
}

export const conflicting = (fresh: PullRead): boolean => fresh.mergeable === false || fresh.mergeable_state === DIRTY;

export const UP_TO_BASE = { merged: 'merged', conflict: 'conflict', protected: 'protected', refused: 'refused' } as const;
export type UpToBase = { kind: typeof UP_TO_BASE.merged } | { kind: typeof UP_TO_BASE.conflict | typeof UP_TO_BASE.protected; files: string[] } | { kind: typeof UP_TO_BASE.refused; text: string };
const baseRef = (task: Task): string => `refs/duckdock/base/${task.id}`;
export async function fetchBase(task: Task, pull: PullRequestRow): Promise<void> {
  const from = `${pull.site}/${pull.repo}.git`;
  let access = NO_ACCESS;
  try {
    access = await remoteAccess(from, task);
    await gitWith(task.worktree ?? '', access.env, ['fetch', '--no-tags', from, `+refs/heads/${pull.base_ref}:${baseRef(task)}`]);
  } catch (e) { throw new Error(access.hide(e instanceof Error ? e.message : String(e))); }
}

export async function holdsBase(task: Task): Promise<boolean> {
  return git(task.worktree ?? '', 'merge-base', '--is-ancestor', baseRef(task), 'HEAD').then(() => true, () => false);
}

export const baseHead = (task: Task): Promise<string> => git(task.worktree ?? '', 'rev-parse', baseRef(task)).then((sha) => sha.trim());

export async function upToBase(task: Task, pull: PullRequestRow, limits: WatchLimits): Promise<UpToBase> {
  const worktree = task.worktree ?? '';
  await fetchBase(task, pull);
  try {
    await gitWith(worktree, asDuckDock, ['merge', '--no-edit', baseRef(task)]);
  } catch {
    const files = (await git(worktree, ...CONFLICTED)).split('\n').map((line) => line.trim()).filter(Boolean);
    const held = protectedOf(files, limits);
    if (!held.length) return { kind: UP_TO_BASE.conflict, files };
    await git(worktree, 'merge', '--abort').catch(() => '');
    return { kind: UP_TO_BASE.protected, files: held };
  }
  const refused = await pushToPull(task, pull);
  return refused ? { kind: UP_TO_BASE.refused, text: refused } : { kind: UP_TO_BASE.merged };
}

export async function changedFilesSince(task: Task, sha: string): Promise<string[]> {
  const worktree = task.worktree ?? '';
  if (!sha || !(await git(worktree, 'cat-file', '-e', `${sha}^{commit}`).then(() => true, () => false))) return [];
  const listed = await git(worktree, 'diff', '--name-only', sha, 'HEAD').catch(() => '');
  return listed.split('\n').map((line) => line.trim()).filter(Boolean);
}

export async function sameAsBase(task: Task, file: string): Promise<boolean> {
  const base = baseRef(task);
  const known = await git(task.worktree ?? '', 'rev-parse', '--verify', '--quiet', base).then(() => true, () => false);
  return known && (await git(task.worktree ?? '', 'diff', '--quiet', base, 'HEAD', '--', file).then(() => true, () => false));
}
