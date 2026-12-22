import { changePull, changeWatch, getTask, keepPulls, liveWatches, type PullWatchRow, listTasks, noteSync, pullsIn, syncOf, type PullFacts, type PullRequestRow, type PullSyncRow } from '../db.js';
import { HTTP } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { hostingTiming } from './timing.js';
import type { SignedReply } from '../services/serviceCommands.js';
import { DETAILS_BATCH, GITHUB, OPEN_PAGE_SIZE, PAGE_SIZE, factsOf, listPulls, pullDetails, type HostConnection, type RepoPlace, type RestRow } from './github.js';
import { isLive, livesFirst } from '../shapes/pulls.shared.js';
import { branchMoved, checkRuns } from './githubWatch.js';
import { asHostConnection, placeKey, samePlace, syncConnection, watchedRepos, type RepoOfProject } from './repos.js';

export const PULL_POLL_MS = 60_000;
const LIMIT_WAIT_MS = 300_000;
const MAX_SLEEP_MS = 60_000;
const MAX_UPDATED_PAGES = 5;
const MAX_OPEN_PAGES = 10;
const SECOND_MS = 1000;
const ACTIVE = ['ready', 'running', 'review'];
const LIMITED: number[] = [HTTP.forbidden, HTTP.tooMany];
const NOT_MODIFIED = HTTP.notModified;
const HASH_MULTIPLIER = 31;
const ETAG = 'if-none-match';

const spread = (key: string): number => [...key].reduce((sum, char) => (sum * HASH_MULTIPLIER + char.charCodeAt(0)) % PULL_POLL_MS, 0);
const dueAt = (place: RepoPlace, now: number): number => syncOf(place)?.next_at || now + spread(placeKey(place));
const seconds = (value: string | undefined): number | null => { const n = Number(value); return value && Number.isFinite(n) ? n * SECOND_MS : null; };

function limitedUntil(reply: SignedReply, now: number): number | null {
  const remaining = reply.headers['x-ratelimit-remaining'];
  const retry = seconds(reply.headers['retry-after']);
  if (!LIMITED.includes(reply.status) && !(reply.status !== NOT_MODIFIED && remaining === '0')) return null;
  if (retry !== null) return now + retry;
  if (remaining === '0') return seconds(reply.headers['x-ratelimit-reset']) ?? now + LIMIT_WAIT_MS;
  return reply.status === HTTP.tooMany ? now + LIMIT_WAIT_MS : null;
}
const nextPoll = (reply: SignedReply, now: number): number => now + Math.max(PULL_POLL_MS, seconds(reply.headers['x-poll-interval']) ?? 0);

interface Paging { query: string; size: number; pages: number; enough: (rows: RestRow[]) => boolean }
async function readPages(c: HostConnection, repo: string, { query, size, pages, enough }: Paging): Promise<RestRow[]> {
  const rows: RestRow[] = [];
  for (let page = 2; page <= pages; page += 1) {
    const got = await listPulls(c, repo, `${query}&per_page=${size}&page=${page}`);
    if (!got.rows) break;
    rows.push(...got.rows);
    if (got.rows.length < size || enough(got.rows)) break;
  }
  return rows;
}

async function readOpen(c: HostConnection, repo: string): Promise<RestRow[]> {
  const first = await listPulls(c, repo, `state=open&per_page=${OPEN_PAGE_SIZE}&page=1`);
  const rows = first.rows ?? [];
  return rows.length < OPEN_PAGE_SIZE ? rows : [...rows, ...(await readPages(c, repo, { query: 'state=open', size: OPEN_PAGE_SIZE, pages: MAX_OPEN_PAGES, enough: () => false }))];
}

async function changedRows(c: HostConnection, place: RepoPlace, first: RestRow[], cursor: number | null): Promise<RestRow[]> {
  if (cursor === null) return [...first, ...(await readOpen(c, place.repo))];
  const newer = (row: RestRow) => Date.parse(row.updated_at) > cursor;
  if (!first.every(newer) || first.length < PAGE_SIZE) return first.filter(newer);
  const more = await readPages(c, place.repo, { query: 'state=all&sort=updated&direction=desc', size: PAGE_SIZE, pages: MAX_UPDATED_PAGES, enough: (rows) => !rows.every(newer) });
  if (!more.every(newer) || more.length < PAGE_SIZE * (MAX_UPDATED_PAGES - 1)) return [...first, ...more].filter(newer);
  return [...first, ...more, ...(await readOpen(c, place.repo))];
}

const unique = (rows: RestRow[]): RestRow[] => [...new Map(rows.map((row) => [row.number, row])).values()];
const isActive = (row: PullRequestRow): boolean => !!row.task_id && ACTIVE.includes(getTask(row.task_id)?.status ?? '');
const UNKNOWN_MERGE = 'unknown';
const followed = (place: RepoPlace, watched: Set<string>): number[] => pullsIn([place]).filter((row) => isLive(row) && !watched.has(row.id) && (row.checks === 'pending' || row.mergeable === UNKNOWN_MERGE || isActive(row))).map((row) => row.number);

async function watchedMoves(c: HostConnection, place: RepoPlace, watches: Map<string, PullWatchRow>): Promise<number[]> {
  const moved: number[] = [];
  for (const row of pullsIn([place]).filter((one) => isLive(one) && one.head_sha)) {
    const watch = watches.get(row.id);
    if (!watch) continue;
    const runs = await checkRuns(c, place.repo, row.head_sha, watch.checks_sha === row.head_sha ? watch.checks_etag : '');
    const base = await branchMoved(c, place.repo, row.base_ref, watch.base_etag);
    if (runs.etag !== watch.checks_etag || row.head_sha !== watch.checks_sha || base.etag !== watch.base_etag) changeWatch(watch.task_id, { checks_etag: runs.etag, checks_sha: row.head_sha, base_etag: base.etag });
    if (runs.changed || base.changed || row.mergeable === UNKNOWN_MERGE) moved.push(row.number);
  }
  return moved;
}

async function withDetails(c: HostConnection, place: RepoPlace, facts: PullFacts[], also: number[]): Promise<PullFacts[]> {
  const numbers = [...new Set([...facts.filter(isLive).map((one) => one.number), ...also])];
  const known = new Map(facts.map((one) => [one.number, one]));
  const out = [...facts];
  for (let at = 0; at < numbers.length; at += DETAILS_BATCH) {
    const read = await pullDetails(c, place.repo, numbers.slice(at, at + DETAILS_BATCH));
    for (const [number, details] of read.details ?? []) {
      const had = known.get(number);
      if (had) Object.assign(had, details);
      else out.push({ host: GITHUB, site: place.site, repo: place.repo, number, ...details });
    }
  }
  return out;
}

function linkByBranch(place: RepoPlace, projectIds: string[]): void {
  const loose = pullsIn([place]).filter((row) => !row.task_id && row.origin === 'outside' && samePlace({ site: place.site, repo: row.head_repo }, place));
  const tasks = listTasks().filter((task) => projectIds.includes(task.project_id) && task.branch);
  for (const task of tasks) {
    const chosen = livesFirst(loose.filter((row) => row.head_ref === task.branch && row.host_created >= task.created))[0];
    if (chosen) changePull(chosen.id, { task_id: task.id, origin: 'branch' });
  }
}

type Noted = Partial<Omit<PullSyncRow, 'site' | 'repo'>>;
function note(place: RepoPlace, had: PullSyncRow | undefined, change: Noted): void {
  noteSync(place, change, change.problem !== undefined && change.problem !== (had?.problem ?? ''));
}

async function poll(place: RepoPlace, projectIds: string[]): Promise<void> {
  const now = Date.now();
  const had = syncOf(place);
  const found = syncConnection(GITHUB, place.site);
  if (!found) { note(place, had, { polled: now, next_at: now + PULL_POLL_MS, problem: m().pullSyncNoConnection }); return; }
  const c = asHostConnection(found);
  const etag = had?.connection === found.id ? had.etag : '';
  const first = await listPulls(c, place.repo, `state=all&sort=updated&direction=desc&per_page=${PAGE_SIZE}&page=1`, etag ? { [ETAG]: etag } : {});
  const limit = limitedUntil(first.reply, now);
  if (limit !== null) { note(place, had, { polled: now, next_at: limit, rate_reset: limit, problem: m().pullSyncLimited }); return; }
  const unchanged = first.reply.status === NOT_MODIFIED;
  if (!unchanged && !first.rows) { note(place, had, { polled: now, next_at: now + PULL_POLL_MS, problem: m().pullSyncRefused(first.reply.status) }); return; }
  const cursor = had?.connection === found.id ? had.cursor ?? null : null;
  const rows = unchanged ? [] : unique(await changedRows(c, place, first.rows ?? [], cursor));
  const facts: PullFacts[] = rows.map((row) => factsOf(place, row));
  const watches = new Map(liveWatches().map((one) => [one.pull_id, one]));
  const also = [...followed(place, new Set(watches.keys())), ...(await watchedMoves(c, place, watches))];
  const kept = await withDetails(c, place, facts, also);
  if (kept.length) keepPulls(kept, now);
  const newest = Math.max(cursor ?? 0, ...rows.map((row) => Date.parse(row.updated_at)));
  note(place, had, { connection: found.id, etag: unchanged ? etag : first.reply.headers.etag ?? '', last_modified: first.reply.headers['last-modified'] ?? '', cursor: newest || cursor, polled: now, next_at: nextPoll(first.reply, now), rate_reset: null, problem: '' });
  linkByBranch(place, projectIds);
}

const running = new Map<string, Promise<void>>();
function pollOnce(repos: RepoOfProject[]): Promise<void> {
  const [place] = repos;
  if (!place) return Promise.resolve();
  const key = placeKey(place);
  const already = running.get(key);
  if (already) return already;
  const work = poll({ site: place.site, repo: place.repo }, repos.map((one) => one.projectId))
    .catch((e: unknown) => { noteSync(place, { polled: Date.now(), next_at: Date.now() + PULL_POLL_MS, problem: m().pullSyncFailed(e instanceof Error ? e.message : String(e)) }, true); })
    .finally(() => running.delete(key));
  running.set(key, work);
  return work;
}

let timer: ReturnType<typeof setTimeout> | undefined;
export async function watchPulls(now = Date.now()): Promise<void> {
  clearTimeout(timer);
  const places = await watchedRepos(GITHUB);
  const acting: Promise<void>[] = [];
  const waiting: number[] = [];
  for (const repos of places.values()) {
    const [place] = repos;
    if (!place) continue;
    const due = dueAt(place, now);
    if (due <= now) acting.push(pollOnce(repos).then(() => { void watchPulls(); }));
    else waiting.push(due);
  }
  timer = setTimeout(() => { void watchPulls(); }, Math.max(0, Math.min(now + MAX_SLEEP_MS, ...waiting) - now));
  timer.unref();
  await Promise.all(acting);
}

export async function syncProject(projectId: string, anew: boolean): Promise<void> {
  const places = await watchedRepos(GITHUB);
  const now = Date.now();
  const mine = [...places.values()].filter((repos) => repos.some((one) => one.projectId === projectId));
  await Promise.all(mine.map((repos) => {
    const [place] = repos;
    const polled = place ? syncOf(place)?.polled ?? 0 : 0;
    return anew && now - polled >= hostingTiming().pullAnewMs ? pollOnce(repos) : Promise.resolve();
  }));
}

export function startPullSync(): void {
  when('pullPushed', (place) => {
    noteSync(place, { next_at: Date.now() });
    void watchPulls();
  });
  void watchPulls();
}
