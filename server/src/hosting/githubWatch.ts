import { z } from 'zod';
import { HTTP } from '../platform/http.js';
import { readJson } from '../platform/stored.js';
import { GITHUB_API } from '../services/hostApps.js';
import { signedReply } from '../services/serviceCommands.js';
import type { HostConnection } from './github.js';
import { trimmedLog } from './watchLimits.js';

const LOG_BYTES = 65_536;
const LOG_TIMEOUT_MS = 30_000;
const COMMENTS_READ = 20;
const THREADS_READ = 100;
const LOG_HOSTS = ['.actions.githubusercontent.com', '.blob.core.windows.net'];
const IF_NONE_MATCH = 'if-none-match';
const ACTIONS_APP = 'github-actions';
const FAILED_CONCLUSIONS = ['failure', 'timed_out', 'startup_failure', 'action_required'];

export const runShape = z.object({
  id: z.number(), name: z.string(), status: z.string(), conclusion: z.string().nullable().default(null), details_url: z.string().nullable().default(null),
  app: z.object({ slug: z.string(), id: z.number().nullable().default(null) }).nullable().default(null), output: z.object({ title: z.string().nullable().default(null), summary: z.string().nullable().default(null) }).default({ title: null, summary: null }),
});
const runsShape = z.object({ check_runs: z.array(runShape).default([]) });
export type CheckRun = z.infer<typeof runShape>;
export const failedRun = (run: CheckRun): boolean => run.status === 'completed' && FAILED_CONCLUSIONS.includes(run.conclusion ?? '');
export const isActionsRun = (run: CheckRun): boolean => run.app?.slug === ACTIONS_APP;

export interface RunsRead { changed: boolean; etag: string; runs: CheckRun[] | null }
export async function checkRuns(c: HostConnection, repo: string, sha: string, etag: string): Promise<RunsRead> {
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'GET', path: `/repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=100`, headers: etag ? { [IF_NONE_MATCH]: etag } : {} });
  if (reply.status === HTTP.notModified) return { changed: false, etag, runs: null };
  const parsed = reply.ok ? runsShape.safeParse(readJson(reply.text, z.unknown(), null)) : null;
  return { changed: true, etag: reply.headers.etag ?? '', runs: parsed?.success ? parsed.data.check_runs : null };
}

export async function branchMoved(c: HostConnection, repo: string, branch: string, etag: string): Promise<{ changed: boolean; etag: string }> {
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'GET', path: `/repos/${repo}/branches/${encodeURIComponent(branch)}`, headers: etag ? { [IF_NONE_MATCH]: etag } : {} });
  if (reply.status === HTTP.notModified) return { changed: false, etag };
  return { changed: reply.ok, etag: reply.headers.etag ?? etag };
}

const logPlace = (location: string): boolean => {
  if (!URL.canParse(location)) return false;
  const url = new URL(location);
  return url.origin === new URL(GITHUB_API).origin || (url.protocol === 'https:' && LOG_HOSTS.some((host) => url.hostname.endsWith(host)));
};

export async function jobLog(c: HostConnection, repo: string, run: CheckRun): Promise<string> {
  const said = [run.output.title, run.output.summary].filter(Boolean).join('\n');
  if (!isActionsRun(run)) return trimmedLog(said);
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'GET', path: `/repos/${repo}/actions/jobs/${run.id}/logs`, keepRedirect: true });
  const location = reply.headers.location ?? '';
  if (!logPlace(location)) return trimmedLog(reply.ok ? reply.text : said);
  const log = await fetch(location, { headers: { range: `bytes=-${LOG_BYTES}` }, redirect: 'error', signal: AbortSignal.timeout(LOG_TIMEOUT_MS) }).then((answer) => (answer.ok ? answer.text() : '')).catch(() => '');
  return trimmedLog(log || said);
}

export async function rerunJob(c: HostConnection, repo: string, run: CheckRun): Promise<boolean> {
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'POST', path: `/repos/${repo}/actions/jobs/${run.id}/rerun`, body: '{}' });
  return reply.ok;
}

const permissionShape = z.object({ permission: z.string() });
export async function permissionOf(c: HostConnection, repo: string, login: string): Promise<string> {
  const reply = await signedReply({ connection: c.id, viewer: c.viewer, method: 'GET', path: `/repos/${repo}/collaborators/${encodeURIComponent(login)}/permission` });
  return reply.ok ? readJson(reply.text, permissionShape, { permission: 'none' }).permission : 'none';
}

const commentShape = z.object({ databaseId: z.number().nullable().default(null), body: z.string(), author: z.object({ login: z.string() }).nullable().default(null), authorAssociation: z.string().default('NONE') });
const threadShape = z.object({ id: z.string(), isResolved: z.boolean(), isOutdated: z.boolean().default(false), path: z.string().nullable().default(null), line: z.number().nullable().default(null), comments: z.object({ nodes: z.array(commentShape) }) });
const threadsAnswer = z.object({ data: z.object({ repository: z.object({ pullRequest: z.object({ reviewThreads: z.object({ nodes: z.array(threadShape) }) }).nullable() }).nullable() }).nullable().default(null) });
export type ReviewThread = z.infer<typeof threadShape>;
export type ThreadComment = z.infer<typeof commentShape>;

const graphql = (c: HostConnection, query: string, variables: Record<string, string | number>) => signedReply({ connection: c.id, viewer: c.viewer, method: 'POST', path: '/graphql', body: JSON.stringify({ query, variables }) });

const THREADS = `query($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { reviewThreads(first: ${THREADS_READ}) { nodes { id isResolved isOutdated path line comments(last: ${COMMENTS_READ}) { nodes { databaseId body author { login } authorAssociation } } } } } } }`;
export async function reviewThreads(c: HostConnection, repo: string, number: number): Promise<ReviewThread[] | null> {
  const [owner = '', name = ''] = repo.split('/');
  const reply = await graphql(c, THREADS, { owner, name, number });
  const parsed = reply.ok ? threadsAnswer.safeParse(readJson(reply.text, z.unknown(), null)) : null;
  return parsed?.success ? parsed.data.data?.repository?.pullRequest?.reviewThreads.nodes ?? null : null;
}

const REPLY = 'mutation($thread: ID!, $body: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { databaseId } } }';
const RESOLVE = 'mutation($thread: ID!) { resolveReviewThread(input: { threadId: $thread }) { thread { id isResolved } } }';
const mutated = z.object({ errors: z.array(z.object({ message: z.string() })).optional() });
const answeredWell = (reply: { ok: boolean; text: string }): boolean => reply.ok && !readJson(reply.text, mutated, { errors: [{ message: '' }] }).errors?.length;

export async function replyToThread(c: HostConnection, thread: string, body: string): Promise<boolean> { return answeredWell(await graphql(c, REPLY, { thread, body })); }
export async function resolveThread(c: HostConnection, thread: string): Promise<boolean> { return answeredWell(await graphql(c, RESOLVE, { thread })); }
