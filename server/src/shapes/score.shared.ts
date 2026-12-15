export const SCORE_OUTCOMES = ['first_time', 'after_returns', 'returned', 'failed', 'undone'] as const;
export type ScoreOutcome = (typeof SCORE_OUTCOMES)[number];
export const ACCEPTED_OUTCOMES: readonly ScoreOutcome[] = ['first_time', 'after_returns'];

export interface TaskScore {
  task_id: string; project_id: string; title: string;
  outcome: ScoreOutcome; returns: number; overridden: boolean; landed: boolean;
  checks_failed: number; holds: number; weighted: number; hours: number; at: number;
  agent: string; pipeline: string; model: string;
}

export interface ScoreSum {
  tasks: number; first_time: number; after_returns: number; returned: number; failed: number; undone: number;
  returns: number; weighted: number;
  first_time_share: number | null; avg_returns: number | null; cost_per_accepted: number | null; median_hours: number | null;
}
export interface ScoreGroup extends ScoreSum { name: string }

export interface RunFacts { steps: number; returns: number; failed: number; weighted: number; ms: number | null }

const PERCENT = 100;
const TENTHS = 10;
const HALF = 2;
const share = (part: number, of: number): number | null => (of ? Math.round((part / of) * PERCENT) : null);
const tenths = (value: number): number => Math.round(value * TENTHS) / TENTHS;

export function median(values: number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / HALF);
  return sorted.length % HALF ? sorted[mid] ?? null : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / HALF;
}

export function sumOf(scores: TaskScore[]): ScoreSum {
  const count = (outcome: ScoreOutcome) => scores.filter((s) => s.outcome === outcome).length;
  const accepted = scores.filter((s) => ACCEPTED_OUTCOMES.includes(s.outcome)).length;
  const returns = scores.reduce((sum, s) => sum + s.returns, 0);
  const weighted = scores.reduce((sum, s) => sum + s.weighted, 0);
  const hours = median(scores.map((s) => s.hours));
  return {
    tasks: scores.length, first_time: count('first_time'), after_returns: count('after_returns'), returned: count('returned'), failed: count('failed'), undone: count('undone'),
    returns, weighted,
    first_time_share: share(count('first_time'), scores.length), avg_returns: scores.length ? tenths(returns / scores.length) : null,
    cost_per_accepted: accepted ? Math.round(weighted / accepted) : null, median_hours: hours === null ? null : tenths(hours),
  };
}

export function groupsOf(scores: TaskScore[], key: (score: TaskScore) => string): ScoreGroup[] {
  const by = new Map<string, TaskScore[]>();
  for (const score of scores) { const name = key(score); by.set(name, [...(by.get(name) ?? []), score]); }
  return [...by.entries()].map(([name, list]) => ({ name, ...sumOf(list) })).sort((a, b) => b.tasks - a.tasks);
}
