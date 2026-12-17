import { deliveredOf } from '../platform/merge.shared.js';
import type { CheckState, PullState } from './pulls.shared.js';

export type WhereResult =
  | { kind: 'pull'; number: number; url: string; state: PullState; checks: CheckState }
  | { kind: 'merged'; into: string; files: number }
  | { kind: 'branch'; branch: string };

export interface ResultFacts { pulls?: { number: number; url: string; state: PullState; checks: CheckState }[]; delivered?: string; kept_branch?: string; branch: string | null }

export function whereResult(task: ResultFacts): WhereResult | null {
  const [pull] = task.pulls ?? [];
  if (pull) return { kind: 'pull', number: pull.number, url: pull.url, state: pull.state, checks: pull.checks };
  const delivered = deliveredOf(task.delivered);
  if (delivered && delivered.after !== delivered.before) return { kind: 'merged', into: delivered.into, files: delivered.files.length };
  const branch = task.kept_branch || task.branch;
  return branch ? { kind: 'branch', branch } : null;
}
