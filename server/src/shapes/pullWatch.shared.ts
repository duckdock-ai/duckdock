import type { CheckCounts, CheckState } from './pulls.shared.js';

export const WATCH_ENDS = ['merged', 'closed', 'time', 'stopped', 'green'] as const;
export type WatchEnd = (typeof WATCH_ENDS)[number];
export const PROBLEM_KINDS = ['check', 'thread', 'conflict', 'files'] as const;
export type ProblemKind = (typeof PROBLEM_KINDS)[number];
export const ANSWER_OUTCOMES = ['fixed', 'answered', 'person'] as const;
export type AnswerOutcome = (typeof ANSWER_OUTCOMES)[number];

export interface WatchProblem { key: string; kind: ProblemKind; title: string; pushes: number; tried: string[]; handed: string; fixing: boolean }
export interface PendingAnswer { thread: string; reply: string; outcome: Exclude<AnswerOutcome, 'person'>; kind: string; from_sha: string }

export interface WatchShown {
  pull_id: string;
  number: number;
  url: string;
  until: number;
  ended: number | null;
  ended_why: string;
  checks: CheckState;
  checks_counts: CheckCounts;
  threads_open: number;
  conflicting: boolean;
  handed: WatchProblem[];
  green: boolean;
  waits_for_word: boolean;
}

export const WATCH_SETTINGS = { days: 'watch_days', pushes: 'watch_pushes', protectedFiles: 'watch_protected', toPerson: 'watch_to_person', flaky: 'watch_flaky', never: 'watch_never', repeats: 'watch_repeats', until: 'watch_until' } as const;
export const WATCH_UNTIL = ['merged', 'green'] as const;

export const WATCH_DEFAULTS = {
  days: '7',
  pushes: '3',
  repeats: '2',
  protectedFiles: ['.github/**', 'CODEOWNERS', '**/CODEOWNERS', 'AGENTS.md', '**/AGENTS.md', 'CLAUDE.md', '**/CLAUDE.md', '.claude/**', '**/.claude/**', '.githooks/**', '.husky/**', '**/.git/hooks/**', '.env', '.env.*', '**/.env', '**/.env.*', '**/*.pem', '**/*.key', '**/*.p12', '**/id_rsa*', '**/id_ed25519*', '**/*secret*', '**/*credential*', '**/.npmrc', '**/.netrc'].join('\n'),
  toPerson: [
    'redesign | comment | \\b(redesign|re-?architect|rethink|different approach|start over)\\b',
    'security | comment | \\b(security|vulnerab|CVE-\\d|injection|XSS|CSRF|leaks? (a )?secret)',
    'security | check | \\b(codeql|security|secret scanning|dependency review)\\b',
    'design debate | comment | \\b(I disagree|not convinced|let\'?s discuss|debatable|trade-?offs?)\\b',
  ].join('\n'),
  flaky: [
    'ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN',
    'socket hang up',
    '\\b(502|503|504) (Bad Gateway|Service Unavailable|Gateway Time-?out)',
    'API rate limit|rate limit exceeded',
    'The runner has received a shutdown signal',
    'lost communication with the server',
    'Could not resolve host',
    'TLS handshake timeout',
    'No space left on device',
  ].join('\n'),
} as const;

export interface WatchRefusal { programs: string[]; words?: string[][]; flags?: string[]; text?: string[] }
const MERGE_TEXT = ['/merge', 'mergePullRequest', 'enablePullRequestAutoMerge', 'auto_merge', 'APPROVE', 'addPullRequestReview'];
export const WATCH_NEVER: WatchRefusal[] = [
  { programs: ['gh'], words: [['pr'], ['merge']] },
  { programs: ['gh'], words: [['pr'], ['review']], flags: ['--approve', '-a'] },
  { programs: ['gh'], words: [['api']], text: MERGE_TEXT },
  { programs: ['curl', 'wget', 'http', 'https', 'xh'], text: MERGE_TEXT },
  { programs: ['git'], words: [['push']], flags: ['--force', '-f', '--force-with-lease', '--force-if-includes', '--mirror'] },
  { programs: ['git'], words: [['push']], text: ['+'] },
];
