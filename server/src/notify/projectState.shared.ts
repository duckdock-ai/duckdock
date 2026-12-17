import type { TaskState } from '../shapes/taskStates.shared.js';

export interface WorkTask { id: string; title: string; status: TaskState; kind?: string | undefined; parent_id?: string | null | undefined; archived?: number | null | undefined; waits: string | null; updated: number }
export interface EpicWork<T> { epic: T; done: number; total: number; tasks: T[] }
export interface Work<T> { epics: EpicWork<T>[]; loose: T[]; running: T[]; waiting: T[]; stuck: T[]; done: number; total: number }

export interface StatePage { id: string; title: string; updated: number; task_id: string | null }
export interface StateArea extends StatePage { pages: number }
export const CHANGE_KINDS = ['done', 'decision', 'diagram'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export interface StateChange { kind: ChangeKind; id: string; title: string; at: number; task_id: string | null; fresh: boolean }
export interface StateKnowledge { plan: StatePage | null; areas: StateArea[]; decisions: StatePage[]; decisions_total: number; diagrams: StatePage[] }
export interface RunningTask { id: string; title: string; agent: string; step: string; activity: string; since: number | null }
export interface ProjectState {
  project_id: string; project: string; since: number;
  counts: { running: number; waiting: number; stuck: number; done: number; total: number };
  epics: { id: string; title: string; state: TaskState; done: number; total: number; tasks: { id: string; title: string; status: TaskState; waits: string | null }[] }[];
  loose: { id: string; title: string; status: TaskState; waits: string | null }[];
  running: RunningTask[]; waiting: { id: string; title: string; waits: string | null }[]; stuck: { id: string; title: string }[];
  knowledge: StateKnowledge; changes: StateChange[];
}

const ATTENTION: readonly TaskState[] = ['blocked', 'review', 'running', 'ready', 'backlog', 'done'];
const byAttention = (a: WorkTask, b: WorkTask) => ATTENTION.indexOf(a.status) - ATTENTION.indexOf(b.status) || b.updated - a.updated;
const isDone = (task: WorkTask) => task.status === 'done';
export const isStuck = (task: Pick<WorkTask, 'status'>): boolean => task.status === 'blocked';
export const waitsForPerson = (task: Pick<WorkTask, 'status' | 'waits'>): boolean => task.waits !== null && !isStuck(task);
const isEpicTask = (task: WorkTask) => task.kind === 'epic';

export function workOf<T extends WorkTask>(all: readonly T[]): Work<T> {
  const live = all.filter((task) => !task.archived);
  const tasks = live.filter((task) => !isEpicTask(task));
  const epics = live.filter(isEpicTask).map((epic) => {
    const own = tasks.filter((task) => task.parent_id === epic.id).sort(byAttention);
    return { epic, done: own.filter(isDone).length, total: own.length, tasks: own };
  }).sort((a, b) => Number(a.total > 0 && a.done === a.total) - Number(b.total > 0 && b.done === b.total) || b.epic.updated - a.epic.updated);
  const epicIds = new Set(epics.map((one) => one.epic.id));
  return {
    epics,
    loose: tasks.filter((task) => !task.parent_id || !epicIds.has(task.parent_id)).sort(byAttention),
    running: tasks.filter((task) => task.status === 'running'),
    waiting: tasks.filter(waitsForPerson).sort(byAttention),
    stuck: tasks.filter(isStuck),
    done: tasks.filter(isDone).length,
    total: tasks.length,
  };
}
