import { ENDED, runBounded } from '../platform/shell.js';
import { gitEnv } from '../platform/shadow.js';

const GIT_TIMEOUT_MS = 5_000;
const NOT_ANCESTOR_EXIT = 1;

export const RELATION = { behind: 'behind', ahead: 'ahead', diverged: 'diverged' } as const;
export type FreshnessRelation = (typeof RELATION)[keyof typeof RELATION];
export const UNKNOWN_REASON = { missingGraphCommit: 'missing-graph-commit', headUnavailable: 'git-head-unavailable', graphCommitUnavailable: 'graph-commit-unavailable', timeout: 'git-command-timeout' } as const;
export type UnknownReason = (typeof UNKNOWN_REASON)[keyof typeof UNKNOWN_REASON];

export type MapFreshness =
  | { status: 'fresh'; graphCommitHash: string; headCommitHash: string; changedFileCount: 0; changedFiles: []; commitsBehind: 0; commitsAhead: 0 }
  | { status: 'stale'; relation: FreshnessRelation; graphCommitHash: string; headCommitHash: string; changedFileCount: number; changedFiles: string[]; commitsBehind: number; commitsAhead: number }
  | { status: 'unknown'; reason: UnknownReason; graphCommitHash?: string; headCommitHash?: string };

class GitCommandError extends Error {
  constructor(readonly exitCode: number | null, readonly timedOut: boolean) { super(timedOut ? 'git timed out' : `git exited with ${exitCode ?? 'no code'}`); }
}

async function runGit(root: string, args: string[]): Promise<string> {
  const ran = await runBounded('git', args, { cwd: root, env: { ...gitEnv(root), GIT_TERMINAL_PROMPT: '0' }, timeoutMs: GIT_TIMEOUT_MS });
  if (ran.ended === ENDED.timedOut) throw new GitCommandError(null, true);
  if (ran.code !== 0) throw new GitCommandError(ran.code, false);
  return ran.stdout;
}

async function isAncestor(root: string, ancestor: string, descendant: string): Promise<boolean> {
  try {
    await runGit(root, ['merge-base', '--is-ancestor', ancestor, descendant]);
    return true;
  } catch (error) {
    if (error instanceof GitCommandError && error.exitCode === NOT_ANCESTOR_EXIT) return false;
    throw error;
  }
}

const unknownReason = (error: unknown, fallback: UnknownReason): UnknownReason => (error instanceof GitCommandError && error.timedOut ? UNKNOWN_REASON.timeout : fallback);
const verified = async (root: string, ref: string) => (await runGit(root, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`])).trim();
const nulPaths = (raw: string) => [...new Set(raw.split('\0').filter(Boolean))].sort();

async function staleOf(root: string, graphCommitHash: string, headCommitHash: string, changedFiles: string[]): Promise<MapFreshness> {
  const [counts, graphIsAncestor, headIsAncestor] = await Promise.all([
    runGit(root, ['rev-list', '--left-right', '--count', `${graphCommitHash}...${headCommitHash}`]),
    isAncestor(root, graphCommitHash, headCommitHash),
    isAncestor(root, headCommitHash, graphCommitHash),
  ]);
  const [commitsAhead = Number.NaN, commitsBehind = Number.NaN] = counts.trim().split(/\s+/).map((value) => Number.parseInt(value, 10));
  if (!Number.isFinite(commitsAhead) || !Number.isFinite(commitsBehind) || commitsAhead < 0 || commitsBehind < 0) throw new GitCommandError(null, false);
  const relation = graphIsAncestor ? RELATION.behind : headIsAncestor ? RELATION.ahead : RELATION.diverged;
  return { status: 'stale', relation, graphCommitHash, headCommitHash, changedFileCount: changedFiles.length, changedFiles, commitsBehind, commitsAhead };
}

export async function mapFreshness(root: string, branch: string, mapCommit: string): Promise<MapFreshness> {
  if (!mapCommit) return { status: 'unknown', reason: UNKNOWN_REASON.missingGraphCommit };
  let headCommitHash: string;
  try { headCommitHash = await verified(root, branch); } catch (error) { return { status: 'unknown', reason: unknownReason(error, UNKNOWN_REASON.headUnavailable), graphCommitHash: mapCommit }; }
  let graphCommitHash: string;
  let changedFiles: string[];
  try {
    graphCommitHash = await verified(root, mapCommit);
    changedFiles = nulPaths(await runGit(root, ['diff', '--name-only', '-z', graphCommitHash, headCommitHash]));
  } catch (error) {
    return { status: 'unknown', reason: unknownReason(error, UNKNOWN_REASON.graphCommitUnavailable), graphCommitHash: mapCommit, headCommitHash };
  }
  if (graphCommitHash === headCommitHash || !changedFiles.length) return { status: 'fresh', graphCommitHash, headCommitHash, changedFileCount: 0, changedFiles: [], commitsBehind: 0, commitsAhead: 0 };
  try { return await staleOf(root, graphCommitHash, headCommitHash, changedFiles); } catch (error) {
    return { status: 'unknown', reason: unknownReason(error, UNKNOWN_REASON.graphCommitUnavailable), graphCommitHash, headCommitHash };
  }
}
