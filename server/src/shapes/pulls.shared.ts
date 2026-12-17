export const PULL_STATES = ['open', 'draft', 'merged', 'closed'] as const;
export type PullState = (typeof PULL_STATES)[number];
export const CHECK_STATES = ['passing', 'failing', 'pending', ''] as const;
export type CheckState = (typeof CHECK_STATES)[number];
export const REVIEW_STATES = ['approved', 'changes_requested', 'review_required', ''] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];
export const PULL_ORIGINS = ['step', 'branch', 'taken', 'outside'] as const;
export type PullOrigin = (typeof PULL_ORIGINS)[number];
export const PULL_FILTERS = ['open', 'review_requested', 'inbox', 'mine', 'bots', 'closed'] as const;
export type PullFilter = (typeof PULL_FILTERS)[number];
export const PULL_WAITS = ['review_requested', 'checks_failed', 'watch_handed', 'ready_to_merge'] as const;
export type PullWait = (typeof PULL_WAITS)[number];

export interface CheckCounts { passed: number; failed: number; running: number; skipped: number }
export const NO_CHECKS: CheckCounts = { passed: 0, failed: 0, running: 0, skipped: 0 };

export interface PullShown {
  id: string;
  host: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  author: string;
  author_bot: boolean;
  state: PullState;
  head_ref: string;
  head_sha: string;
  base_ref: string;
  fork: boolean;
  can_modify: boolean;
  labels: string[];
  review: ReviewState;
  review_requested: string[];
  checks: CheckState;
  checks_counts: CheckCounts;
  comments: number;
  threads_open: number;
  mergeable: string;
  additions: number;
  deletions: number;
  files: number;
  task_id: string | null;
  origin: PullOrigin;
  host_created: number;
  host_updated: number;
}

export interface RepoShown { host: string; site: string; repo: string }
export interface PullRefs { pulls: PullShown[]; repos: RepoShown[] }
export interface PullSyncShown { repo: string; polled: number | null; problem: string; limited_until: number | null }
export interface PullList { pulls: PullShown[]; syncs: PullSyncShown[]; logins: string[] }
export interface PullRemoteStep { kind: 'remote'; folder: string; others: { remote: string; host: string }[]; add: string; create: string }
export interface PullAccessStep { kind: 'access'; app: boolean; gh: { installed: boolean; login: string; sign_in: string } | null }
export type PullSetupStep = PullRemoteStep | PullAccessStep;
export interface PullSetup { steps: PullSetupStep[] }
export interface PullWaiting { kind: PullWait; pull: PullShown; text?: string }

export const isLive = (pull: { state?: string }): boolean => pull.state === 'open' || pull.state === 'draft';
export const livesFirst = <T extends { state: string; host_updated: number }>(pulls: T[]): T[] => [...pulls].sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || b.host_updated - a.host_updated);
