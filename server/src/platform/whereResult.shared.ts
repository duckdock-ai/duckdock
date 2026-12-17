import { deliveredOf } from './merge.shared.js';

export type WhereResult<S extends string = string, C extends string = string> =
  | { kind: 'pull'; number: number; url: string; state: S; checks: C }
  | { kind: 'merged'; into: string; files: number }
  | { kind: 'branch'; branch: string };

export interface ResultFacts<S extends string = string, C extends string = string> { pulls?: { number: number; url: string; state: S; checks: C }[]; delivered?: string; kept_branch?: string; branch: string | null }

export function whereResult<S extends string, C extends string>(task: ResultFacts<S, C>): WhereResult<S, C> | null {
  const [pull] = task.pulls ?? [];
  if (pull) return { kind: 'pull', number: pull.number, url: pull.url, state: pull.state, checks: pull.checks };
  const delivered = deliveredOf(task.delivered);
  if (delivered && delivered.after !== delivered.before) return { kind: 'merged', into: delivered.into, files: delivered.files.length };
  const branch = task.kept_branch || task.branch;
  return branch ? { kind: 'branch', branch } : null;
}
