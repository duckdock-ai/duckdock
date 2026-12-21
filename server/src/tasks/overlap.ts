import { addEvent, listTasks, taskBrief, taskNeeds, taskTouched, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { areaOf } from '../models/codeMap.shared.js';
import { graphOverlap } from '../map/taskTouch.js';
import { sharedPaths, touchedPaths } from '../shapes/touched.shared.js';
import type { TaskState } from '../shapes/taskStates.shared.js';

export const OVERLAP_KIND = { files: 'files', symbols: 'symbols', dependency: 'dependency' } as const;
export type OverlapKind = (typeof OVERLAP_KIND)[keyof typeof OVERLAP_KIND];
export interface OverlapSide { id: string; title: string }
export interface Overlap { a: OverlapSide; b: OverlapSide; kind: OverlapKind; where: string[]; areas: string[]; strength: number }

export const OVERLAP_WHERE = 5;
const WORKING: readonly TaskState[] = ['ready', 'running', 'review', 'blocked'];

export const pathsOf = (task: Pick<Task, 'touched' | 'brief'>): string[] => touchedPaths(taskTouched(task), taskBrief(task).scope);
export const isLive = (task: Task): boolean => task.kind === 'task' && !task.archived && (WORKING.includes(task.status) || (task.status === 'backlog' && !!task.worktree));

const sameFork = (a: Task, b: Task): boolean => a.called_by === b.id || b.called_by === a.id || (!!a.called_by && a.called_by === b.called_by);
const ordered = (a: Task, b: Task): boolean => taskNeeds(a).includes(b.id) || taskNeeds(b).includes(a.id);
const side = (task: Task): OverlapSide => ({ id: task.id, title: task.title });
const LINK = ' → ';
const DECLARATION = '#';
const filesOfLink = (where: string): string[] => where.split(LINK).map((id) => id.slice(0, Math.max(0, id.lastIndexOf(DECLARATION))));
const areasOf = (paths: string[]): string[] => [...new Set(paths.filter(Boolean).map((path) => areaOf(path).id))];

export function overlapOf(a: Task, b: Task): Overlap | null {
  if (a.id === b.id || a.project_id !== b.project_id || sameFork(a, b) || ordered(a, b)) return null;
  const mine = pathsOf(a);
  const theirs = pathsOf(b);
  const shared = sharedPaths(mine, theirs);
  const graph = graphOverlap(a.project_id, a.id, b.id);
  if (graph?.kind === OVERLAP_KIND.symbols || (!shared.length && graph)) return { a: side(a), b: side(b), kind: graph.kind, where: graph.where, areas: areasOf(graph.where.flatMap(filesOfLink)), strength: graph.strength };
  if (!shared.length) return null;
  const strength = shared.length / Math.max(1, Math.min(mine.length, theirs.length));
  return { a: side(a), b: side(b), kind: OVERLAP_KIND.files, where: shared.slice(0, OVERLAP_WHERE), areas: areasOf(shared), strength: Math.min(1, strength) };
}

export const whereOf = (pair: Overlap): string => m().overlapWhere[pair.kind](pair.where.join(', '));

export function overlapsOf(task: Task, others: Task[] = listTasks()): Overlap[] {
  return others.filter((other) => other.project_id === task.project_id && isLive(other)).flatMap((other) => overlapOf(task, other) ?? []);
}

export function notePlannedOverlaps(task: Task): Overlap[] {
  const found = overlapsOf(task);
  for (const one of found) addEvent(task.id, 'system', 'dock', m().overlapPlanned(one.b.title, whereOf(one)));
  return found;
}

export function toldPairs(projectId: string, tasks: Task[] = listTasks()): Overlap[] {
  const live = tasks.filter((task) => task.project_id === projectId && isLive(task));
  return live.flatMap((task) => taskTouched(task).told.filter((id) => id > task.id).flatMap((id) => {
    const other = live.find((one) => one.id === id);
    return (other && overlapOf(task, other)) ?? [];
  }));
}
