import type { TaskState } from '../shapes/taskStates.shared.js';

export interface TaskWaiting { kind: string; people: string[] }
export interface Counted { status: string; kind?: string | undefined; archived?: number | null | undefined; waiting?: TaskWaiting | null | undefined; author?: string | undefined }
export interface WorkTask extends Counted { id: string; title: string; status: TaskState; parent_id?: string | null | undefined; project_id?: string | undefined; updated: number }
export interface EpicWork<T> { epic: T; done: number; total: number; tasks: T[] }
export interface Work<T> { epics: EpicWork<T>[]; elsewhere: EpicWork<T>[]; loose: T[]; running: T[]; waiting: T[]; stuck: T[]; done: number; total: number }

export interface StatePage { id: string; title: string; updated: number; task_id: string | null }
export interface StateArea extends StatePage { pages: number }
const CHANGE_KINDS = ['done', 'decision', 'diagram'] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];
export interface StateChange { kind: ChangeKind; id: string; title: string; at: number; task_id: string | null; fresh: boolean }
export interface StateKnowledge { plan: StatePage | null; areas: StateArea[]; decisions: StatePage[]; decisions_total: number; diagrams: StatePage[] }
export interface RunningTask { id: string; title: string; agent: string; step: string; activity: string; since: number | null }
export const STATE_PARTS = ['work', 'knowledge', 'changes'] as const;
export type StatePart = (typeof STATE_PARTS)[number];
export interface StateTask { id: string; title: string; status: TaskState; waits: string | null; project?: string }
export interface StateEpic { id: string; title: string; state: TaskState; done: number; total: number; project?: string; tasks: StateTask[] }
export interface StateWork {
  counts: { running: number; waiting: number; stuck: number; done: number; total: number };
  epics: StateEpic[];
  elsewhere: StateEpic[];
  loose: StateTask[];
  running: RunningTask[]; waiting: { id: string; title: string; waits: string | null }[]; stuck: { id: string; title: string }[];
}
export interface ProjectState extends Partial<StateWork> {
  project_id: string; project: string; since: number;
  knowledge?: StateKnowledge; changes?: StateChange[];
}

export const WORK_KINDS = ['running', 'waiting', 'stuck'] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
export type WorkCounts = Record<WorkKind, number>;
const NO_COUNTS: WorkCounts = { running: 0, waiting: 0, stuck: 0 };
export type Scope = 'mine' | 'team';

export function workKindOf(task: Pick<Counted, 'status' | 'waiting'>): WorkKind | null {
  if (task.status === 'running') return 'running';
  if (task.status === 'blocked') return 'stuck';
  return task.waiting ? 'waiting' : null;
}
export const concerns = (task: Pick<Counted, 'waiting' | 'author'>, me: string | null, scope: Scope): boolean => {
  if (!me || scope === 'team') return true;
  if (task.waiting) return !task.waiting.people.length || task.waiting.people.includes(me);
  return !task.author || task.author === me;
};
export const isWork = (task: Counted): boolean => !task.archived && task.kind !== 'epic';

export function shownKind(task: Counted, me: string | null, scope: Scope): WorkKind | null {
  const kind = isWork(task) ? workKindOf(task) : null;
  return kind === 'running' || (kind && concerns(task, me, scope)) ? kind : null;
}
export const waitingOnMe = (tasks: readonly Counted[], me: string | null): number => {
  const counts = countWork(tasks, me, 'mine');
  return counts.waiting + counts.stuck;
};

export interface ProjectCounts extends WorkCounts { project_id: string }

export function acrossProjects(tasks: readonly (Counted & { project_id: string })[], me: string | null): { total: WorkCounts; projects: ProjectCounts[] } {
  const by = new Map<string, Counted[]>();
  for (const task of tasks) by.set(task.project_id, [...(by.get(task.project_id) ?? []), task]);
  const projects = [...by].map(([project_id, own]): ProjectCounts => ({ project_id, ...countWork(own, me, 'mine') })).filter((one) => WORK_KINDS.some((kind) => one[kind] > 0));
  const total = projects.reduce((sum, one) => ({ running: sum.running + one.running, waiting: sum.waiting + one.waiting, stuck: sum.stuck + one.stuck }), NO_COUNTS);
  return { total, projects };
}
export const waitingElsewhere = (tasks: readonly (Counted & { project_id: string })[], me: string | null, projectId: string): ProjectCounts[] => acrossProjects(tasks, me).projects.filter((one) => one.project_id !== projectId && one.waiting > 0);

export function countWork(tasks: readonly Counted[], me: string | null, scope: Scope): WorkCounts {
  const counts = { ...NO_COUNTS };
  for (const task of tasks) {
    const kind = shownKind(task, me, scope);
    if (kind) counts[kind] += 1;
  }
  return counts;
}

const ATTENTION: readonly TaskState[] = ['blocked', 'review', 'running', 'ready', 'backlog', 'done'];
const byAttention = (a: WorkTask, b: WorkTask) => ATTENTION.indexOf(a.status) - ATTENTION.indexOf(b.status) || b.updated - a.updated;
const isDone = (task: WorkTask) => task.status === 'done';
const isEpicTask = (task: WorkTask) => task.kind === 'epic';
const ofKind = (kind: WorkKind) => (task: WorkTask) => workKindOf(task) === kind;

const epicOf = <T extends WorkTask>(epic: T, members: readonly T[]): EpicWork<T> => {
  const own = members.filter((task) => task.parent_id === epic.id).sort(byAttention);
  return { epic, done: own.filter(isDone).length, total: own.length, tasks: own };
};
const finishedLast = <T extends WorkTask>(a: EpicWork<T>, b: EpicWork<T>) => Number(a.total > 0 && a.done === a.total) - Number(b.total > 0 && b.done === b.total) || b.epic.updated - a.epic.updated;

export function workOf<T extends WorkTask>(all: readonly T[], projectId?: string): Work<T> {
  const live = all.filter((task) => !task.archived);
  const here = (task: T) => projectId === undefined || task.project_id === projectId;
  const every = live.filter((task) => !isEpicTask(task));
  const tasks = every.filter(here);
  const epics = live.filter((task) => isEpicTask(task) && here(task)).map((epic) => epicOf(epic, every)).sort(finishedLast);
  const elsewhere = live.filter((task) => isEpicTask(task) && !here(task)).map((epic) => epicOf(epic, tasks)).filter((one) => one.total > 0).sort(finishedLast);
  const epicIds = new Set([...epics, ...elsewhere].map((one) => one.epic.id));
  return {
    epics,
    elsewhere,
    loose: tasks.filter((task) => !task.parent_id || !epicIds.has(task.parent_id)).sort(byAttention),
    running: tasks.filter(ofKind('running')),
    waiting: tasks.filter(ofKind('waiting')).sort(byAttention),
    stuck: tasks.filter(ofKind('stuck')),
    done: tasks.filter(isDone).length,
    total: tasks.length,
  };
}

export const WAIT_ORDER: readonly string[] = ['repeated', 'question', 'stopped', 'held', 'unfinished', 'unreported', 'accept', 'start'];
interface ForMe { id: string; kind?: string | undefined; waiting?: TaskWaiting | null | undefined; author?: string | undefined; updated: number }
type Snoozed = (kind: 'task', id: string, wait: string) => boolean;
const urgencyOf = (task: ForMe): number => WAIT_ORDER.indexOf(task.waiting?.kind ?? '');

export function tasksForMe<T extends ForMe>(tasks: readonly T[], me: string | null, scope: Scope, isSnoozed: Snoozed): T[] {
  return tasks
    .filter((task) => task.kind !== 'epic' && concerns(task, me, scope) && !!task.waiting && !isSnoozed('task', task.id, task.waiting.kind))
    .sort((a, b) => urgencyOf(a) - urgencyOf(b) || a.updated - b.updated);
}
