import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { MINUTE_MS } from '../platform/units.js';
import { signedReply, type SignedReply } from '../services/serviceCommands.js';
import type { HostConnection } from './github.js';
import { runShape, type CheckRun } from './githubWatch.js';

export const PAGE_SIZE = 100;
export const MAX_PAGES = 20;
const REQUIRED_CACHE_MINUTES = 5;
export const REQUIRED_CACHE_MS = REQUIRED_CACHE_MINUTES * MINUTE_MS;
const ANY_APP = -1;
const REQUIRED_RULE = 'required_status_checks';
const PASSING = ['success', 'skipped', 'neutral'];
const FAILING_RUNS = ['failure', 'cancelled', 'timed_out', 'action_required', 'startup_failure', 'stale'];
const FAILING_STATUSES = ['failure', 'error'];

export class ChecksUnread extends Error {
  constructor(readonly status: number) { super(`GitHub answered ${status}`); }
}

export interface Required { context: string; app: number | null }
export type RequiredSource = 'rules' | 'none' | 'hidden';
export interface RequiredRead { required: Required[]; source: RequiredSource }

const appOf = (id: number | null | undefined): number | null => (id === undefined || id === null || id === ANY_APP ? null : id);
const branchShape = z.object({
  protected: z.boolean().default(false),
  protection: z.object({ required_status_checks: z.object({ contexts: z.array(z.string()).default([]), checks: z.array(z.object({ context: z.string(), app_id: z.number().nullable().optional() })).default([]) }).nullable().optional() }).nullable().optional(),
});
const rulesShape = z.array(z.object({ type: z.string(), parameters: z.object({ required_status_checks: z.array(z.object({ context: z.string(), integration_id: z.number().nullable().optional() })).default([]) }).partial().optional() }));

async function got(c: HostConnection, path: string): Promise<SignedReply> {
  return signedReply({ connection: c.id, viewer: c.viewer, method: 'GET', path });
}
function parsed<T>(reply: SignedReply, shape: z.ZodType<T>): T {
  if (!reply.ok) throw new ChecksUnread(reply.status);
  const read = shape.safeParse(readJson(reply.text, z.unknown(), null));
  if (!read.success) throw new ChecksUnread(reply.status);
  return read.data;
}

async function pages<T>(c: HostConnection, path: string, shape: z.ZodType<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const one = parsed(await got(c, `${path}${path.includes('?') ? '&' : '?'}per_page=${PAGE_SIZE}&page=${page}`), shape);
    all.push(...one);
    if (one.length < PAGE_SIZE) return all;
  }
  throw new ChecksUnread(0);
}

const cache = new Map<string, { at: number; read: RequiredRead }>();
export async function requiredChecks(c: HostConnection, repo: string, base: string, now = Date.now()): Promise<RequiredRead> {
  const key = `${c.id} ${repo} ${base}`;
  const kept = cache.get(key);
  if (kept && now - kept.at < REQUIRED_CACHE_MS) return kept.read;
  const branch = parsed(await got(c, `/repos/${repo}/branches/${encodeURIComponent(base)}`), branchShape);
  const fromRules = (await pages(c, `/repos/${repo}/rules/branches/${encodeURIComponent(base)}`, rulesShape))
    .filter((rule) => rule.type === REQUIRED_RULE).flatMap((rule) => rule.parameters?.required_status_checks ?? []).map((one) => ({ context: one.context, app: appOf(one.integration_id) }));
  const protection = branch.protection?.required_status_checks;
  const fromProtection = [...(protection?.checks ?? []).map((one) => ({ context: one.context, app: appOf(one.app_id) })), ...(protection?.contexts ?? []).map((context) => ({ context, app: null }))];
  const required = [...new Map([...fromProtection, ...fromRules].map((one) => [`${one.context} ${one.app ?? ''}`, one])).values()];
  const hidden = branch.protected && branch.protection === undefined;
  const read: RequiredRead = { required, source: required.length ? 'rules' : hidden ? 'hidden' : 'none' };
  cache.set(key, { at: now, read });
  return read;
}

const runsPage = z.object({ total_count: z.number(), check_runs: z.array(runShape) });
export async function allCheckRuns(c: HostConnection, repo: string, sha: string): Promise<CheckRun[]> {
  const runs: CheckRun[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const one = parsed(await got(c, `/repos/${repo}/commits/${sha}/check-runs?filter=latest&per_page=${PAGE_SIZE}&page=${page}`), runsPage);
    runs.push(...one.check_runs);
    if (runs.length >= one.total_count) return runs;
    if (!one.check_runs.length) break;
  }
  throw new ChecksUnread(0);
}

const statusShape = z.object({ context: z.string(), state: z.string(), target_url: z.string().nullable().default(null) });
const combinedPage = z.object({ total_count: z.number(), statuses: z.array(statusShape) });
export type CommitStatus = z.infer<typeof statusShape>;
export async function allStatuses(c: HostConnection, repo: string, sha: string): Promise<CommitStatus[]> {
  const statuses: CommitStatus[] = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const one = parsed(await got(c, `/repos/${repo}/commits/${sha}/status?per_page=${PAGE_SIZE}&page=${page}`), combinedPage);
    statuses.push(...one.statuses);
    if (statuses.length >= one.total_count) return statuses;
    if (!one.statuses.length) break;
  }
  throw new ChecksUnread(0);
}

export type CheckState = 'passed' | 'failed' | 'running' | 'missing';
export interface SeenCheck { name: string; state: CheckState; link: string; required: boolean }
export interface ChecksVerdict { kind: 'pass' | 'fail' | 'wait'; required: SeenCheck[]; optional: SeenCheck[] }

const runState = (run: CheckRun): CheckState => (run.status !== 'completed' ? 'running' : PASSING.includes(run.conclusion ?? '') ? 'passed' : FAILING_RUNS.includes(run.conclusion ?? '') ? 'failed' : 'running');
const statusState = (status: CommitStatus): CheckState => (status.state === 'success' ? 'passed' : FAILING_STATUSES.includes(status.state) ? 'failed' : 'running');

export function checksVerdict(wanted: Required[] | 'all', runs: CheckRun[], statuses: CommitStatus[]): ChecksVerdict {
  const seen = [
    ...runs.map((run) => ({ name: run.name, app: run.app?.id ?? null, state: runState(run), link: run.details_url ?? '' })),
    ...statuses.map((status) => ({ name: status.context, app: null, state: statusState(status), link: status.target_url ?? '' })),
  ];
  const matches = (need: Required) => (one: (typeof seen)[number]) => one.name === need.context && (need.app === null || one.app === need.app);
  const required: SeenCheck[] = wanted === 'all'
    ? seen.map((one) => ({ name: one.name, state: one.state, link: one.link, required: true }))
    : wanted.map((need) => { const found = seen.find(matches(need)); return { name: need.context, state: found?.state ?? 'missing', link: found?.link ?? '', required: true }; });
  const optional: SeenCheck[] = wanted === 'all' ? [] : seen.filter((one) => !wanted.some((need) => matches(need)(one))).map((one) => ({ name: one.name, state: one.state, link: one.link, required: false }));
  if (required.some((one) => one.state === 'failed')) return { kind: 'fail', required, optional };
  if (!required.length || required.some((one) => one.state !== 'passed')) return { kind: 'wait', required, optional };
  return { kind: 'pass', required, optional };
}
