import { z } from 'zod';
import type { PullFacts } from '../db.js';
import { readJson } from '../platform/stored.js';
import { signedReply, type SignedReply } from '../services/serviceCommands.js';
import { NO_CHECKS, type CheckCounts, type CheckState, type PullState, type ReviewState } from '../shapes/pulls.shared.js';

export const PAGE_SIZE = 30;
export const OPEN_PAGE_SIZE = 100;
export const DETAILS_BATCH = 50;
const THREADS_READ = 100;
const BOT_TYPE = 'Bot';
const BOT_MARK = '[bot]';
export const GITHUB = 'github';

export interface HostConnection { id: string; viewer: string }
export interface RepoPlace { site: string; repo: string }

const userShape = z.object({ login: z.string(), type: z.string().default('User') }).nullable().default(null);
const restRow = z.object({
  number: z.number(),
  node_id: z.string().default(''),
  title: z.string(),
  html_url: z.string(),
  state: z.string(),
  draft: z.boolean().default(false),
  merged_at: z.string().nullable().default(null),
  user: userShape,
  created_at: z.string(),
  updated_at: z.string(),
  head: z.object({ ref: z.string(), sha: z.string(), repo: z.object({ full_name: z.string() }).nullable().default(null) }),
  base: z.object({ ref: z.string() }),
  requested_reviewers: z.array(z.object({ login: z.string() })).default([]),
  labels: z.array(z.object({ name: z.string() })).default([]),
});
const restRows = z.array(restRow);
export type RestRow = z.infer<typeof restRow>;

const stateOf = (row: RestRow): PullState => (row.merged_at ? 'merged' : row.state === 'closed' ? 'closed' : row.draft ? 'draft' : 'open');
const isBot = (user: RestRow['user']): boolean => !!user && (user.type === BOT_TYPE || user.login.endsWith(BOT_MARK));
export const timeOf = (iso: string): number => { const at = Date.parse(iso); return Number.isFinite(at) ? at : 0; };

export function factsOf(place: RepoPlace, row: RestRow): Omit<PullFacts, 'review' | 'checks' | 'checks_counts' | 'comments' | 'threads_open' | 'additions' | 'deletions' | 'files' | 'can_modify' | 'mergeable'> {
  return {
    host: GITHUB, site: place.site, repo: place.repo, number: row.number, node_id: row.node_id, title: row.title, url: row.html_url,
    author: row.user?.login ?? '', author_bot: isBot(row.user) ? 1 : 0, state: stateOf(row),
    head_ref: row.head.ref, head_repo: row.head.repo?.full_name ?? '', head_sha: row.head.sha, base_ref: row.base.ref,
    labels: JSON.stringify(row.labels.map((one) => one.name)), review_requested: JSON.stringify(row.requested_reviewers.map((one) => one.login)),
    host_created: timeOf(row.created_at), host_updated: timeOf(row.updated_at),
  };
}

export interface Listed { reply: SignedReply; rows: RestRow[] | null }
export async function listPulls(connection: HostConnection, repo: string, query: string, headers: Record<string, string> = {}): Promise<Listed> {
  const reply = await signedReply({ connection: connection.id, viewer: connection.viewer, method: 'GET', path: `/repos/${repo}/pulls?${query}`, headers });
  if (!reply.ok) return { reply, rows: null };
  const parsed = restRows.safeParse(readJson(reply.text, z.unknown(), null));
  return { reply, rows: parsed.success ? parsed.data : null };
}

const pullOne = z.object({ body: z.string().nullable().default(null), mergeable: z.boolean().nullable().default(null), mergeable_state: z.string().default(''), maintainer_can_modify: z.boolean().default(false), author_association: z.string().default('NONE'), head: z.object({ repo: z.object({ clone_url: z.string() }).nullable().default(null) }) }).and(restRow);
export type PullRead = z.infer<typeof pullOne>;
export async function readPull(connection: HostConnection, repo: string, number: number): Promise<{ reply: SignedReply; pull: PullRead | null }> {
  const reply = await signedReply({ connection: connection.id, viewer: connection.viewer, method: 'GET', path: `/repos/${repo}/pulls/${number}` });
  const parsed = reply.ok ? pullOne.safeParse(readJson(reply.text, z.unknown(), null)) : null;
  return { reply, pull: parsed?.success ? parsed.data : null };
}

const counted = z.array(z.object({ state: z.string(), count: z.number() })).default([]);
const detailShape = z.object({
  number: z.number(),
  reviewDecision: z.string().nullable().default(null),
  totalCommentsCount: z.number().nullable().default(0),
  maintainerCanModify: z.boolean().default(false),
  additions: z.number().default(0),
  deletions: z.number().default(0),
  changedFiles: z.number().default(0),
  mergeable: z.string().default(''),
  reviewThreads: z.object({ nodes: z.array(z.object({ isResolved: z.boolean() })).default([]) }).default({ nodes: [] }),
  commits: z.object({ nodes: z.array(z.object({ commit: z.object({ oid: z.string(), statusCheckRollup: z.object({ contexts: z.object({ checkRunCountsByState: counted, statusContextCountsByState: counted }) }).nullable().default(null) }) })).default([]) }).default({ nodes: [] }),
}).nullable();
const detailsAnswer = z.object({ data: z.object({ repository: z.record(z.string(), detailShape).nullable() }).nullable().default(null), errors: z.array(z.object({ message: z.string() })).optional() });

const PASSED = ['SUCCESS', 'COMPLETED'];
const FAILED = ['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE', 'ERROR'];
const RUNNING = ['QUEUED', 'IN_PROGRESS', 'WAITING', 'PENDING', 'REQUESTED', 'EXPECTED'];
const SKIPPED = ['SKIPPED', 'NEUTRAL', 'STALE'];
const sumOf = (rows: { state: string; count: number }[], states: string[]) => rows.filter((row) => states.includes(row.state)).reduce((sum, row) => sum + row.count, 0);
export function checksOf(rows: { state: string; count: number }[]): { checks: CheckState; counts: CheckCounts } {
  const counts = { passed: sumOf(rows, PASSED), failed: sumOf(rows, FAILED), running: sumOf(rows, RUNNING), skipped: sumOf(rows, SKIPPED) };
  const checks: CheckState = counts.failed ? 'failing' : counts.running ? 'pending' : counts.passed ? 'passing' : '';
  return { checks, counts };
}
const REVIEWS: Record<string, ReviewState> = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes_requested', REVIEW_REQUIRED: 'review_required' };

export interface Details { review: ReviewState; checks: CheckState; checks_counts: string; comments: number; threads_open: number; additions: number; deletions: number; files: number; can_modify: number; head_sha: string; mergeable: string }
const DETAIL_FIELDS = `number mergeable reviewDecision totalCommentsCount maintainerCanModify additions deletions changedFiles reviewThreads(first: ${THREADS_READ}) { nodes { isResolved } } commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: 1) { checkRunCountsByState { state count } statusContextCountsByState { state count } } } } } }`;
const ALIAS = 'n';

export interface DetailsRead { reply: SignedReply; details: Map<number, Details> | null }
export async function pullDetails(connection: HostConnection, repo: string, numbers: number[]): Promise<DetailsRead> {
  const [owner = '', name = ''] = repo.split('/');
  const fields = numbers.map((n) => `${ALIAS}${n}: pullRequest(number: ${n}) { ${DETAIL_FIELDS} }`).join(' ');
  const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`;
  const reply = await signedReply({ connection: connection.id, viewer: connection.viewer, method: 'POST', path: '/graphql', body: JSON.stringify({ query, variables: { owner, name } }) });
  const parsed = reply.ok ? detailsAnswer.safeParse(readJson(reply.text, z.unknown(), null)) : null;
  const found = parsed?.success ? parsed.data.data?.repository : null;
  if (!found) return { reply, details: null };
  const details = new Map<number, Details>();
  for (const one of Object.values(found)) {
    if (!one) continue;
    const head = one.commits.nodes[0]?.commit;
    const rollup = head?.statusCheckRollup?.contexts;
    const { checks, counts } = rollup ? checksOf([...rollup.checkRunCountsByState, ...rollup.statusContextCountsByState]) : { checks: '' as const, counts: NO_CHECKS };
    details.set(one.number, {
      review: REVIEWS[one.reviewDecision ?? ''] ?? '', checks, checks_counts: JSON.stringify(counts), comments: one.totalCommentsCount ?? 0,
      threads_open: one.reviewThreads.nodes.filter((thread) => !thread.isResolved).length, additions: one.additions, deletions: one.deletions, files: one.changedFiles,
      can_modify: one.maintainerCanModify ? 1 : 0, head_sha: head?.oid ?? '', mergeable: one.mergeable.toLowerCase(),
    });
  }
  return { reply, details };
}
