import { and, asc, eq, like } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { runs, tasks, type Task, type TaskKind } from './schema/index.js';
import { taskNeeds, taskReport, waitEnds, type TaskReport } from '../shapes/pipeline.shared.js';

export { taskCriteria, taskNeeds, taskReport, type Criterion, type TaskReport } from '../shapes/pipeline.shared.js';

type TaskChange = Partial<Omit<Task, 'id'>>;

export const listTasks = (): Task[] => orm.select().from(tasks).orderBy(asc(tasks.updated)).all();
export const getTask = (id: string): Task | undefined => orm.select().from(tasks).where(eq(tasks.id, id)).get();
export function noteReport(taskId: string, part: TaskReport) {
  const task = getTask(taskId);
  if (task) setTask(taskId, { report: JSON.stringify({ ...taskReport(task), ...part }) }, false);
}
export const storyTasks = (storyId: string): Task[] => orm.select().from(tasks).where(eq(tasks.parent_id, storyId)).orderBy(asc(tasks.created)).all();
export const releaseTasks = (releaseId: string): Task[] => orm.select().from(tasks).where(eq(tasks.release_id, releaseId)).orderBy(asc(tasks.created)).all();
export const waitingOn = (id: string): Task[] => orm.select().from(tasks).where(like(tasks.needs, `%"${id}"%`)).all();
function syncStory(storyId: string) {
  const story = getTask(storyId);
  const children = storyTasks(storyId);
  if (!story || !children.length) return;
  const done = children.every((t) => t.status === 'done');
  if (done !== (story.status === 'done')) setTask(story.id, { status: done ? 'done' : 'backlog' });
}
export const waitsFor = (task: Pick<Task, 'needs' | 'stage_id'>): Task[] => taskNeeds(task).map((id) => getTask(id)).filter((t): t is Task => !!t && !waitEnds(task, t));
export const readyTasks = (projectId: string): Task[] =>
  orm.select().from(tasks).where(and(eq(tasks.project_id, projectId), eq(tasks.status, 'ready'), eq(tasks.kind, 'task'))).orderBy(asc(tasks.updated)).all();
export const runningTasks = (projectId: string): Task[] => orm.select().from(tasks).where(and(eq(tasks.project_id, projectId), eq(tasks.status, 'running'))).all();
export function createTask(t: { project_id: string; title: string; description?: string; agent_id?: string | null; pipeline_id?: string | null; kind?: TaskKind; parent_id?: string | null; author?: string }): Task {
  const now = Date.now();
  const task = orm.insert(tasks).values({ id: newId(), project_id: t.project_id, title: t.title, description: t.description ?? '', agent_id: t.agent_id ?? null, pipeline_id: t.pipeline_id ?? null, created: now, updated: now, kind: t.kind ?? 'task', parent_id: t.parent_id ?? null, author: t.author ?? '' }).returning().get();
  if (t.parent_id) syncStory(t.parent_id);
  announce({ type: 'task', task });
  return task;
}
export function setTask(id: string, f: TaskChange, touch = true): Task | undefined {
  const left = f.parent_id === undefined ? null : getTask(id)?.parent_id ?? null;
  const change = touch ? { ...f, updated: Date.now() } : f;
  if (Object.keys(change).length) orm.update(tasks).set(change).where(eq(tasks.id, id)).run();
  const task = getTask(id);
  if (task) announce({ type: 'task', task });
  if (left && left !== task?.parent_id) syncStory(left);
  if (task?.parent_id && (f.status !== undefined || f.parent_id !== undefined)) syncStory(task.parent_id);
  return task;
}
export function claimTask(id: string, activity: string): Task | undefined {
  const now = Date.now();
  const task = orm.update(tasks).set({ status: 'running', activity, run_started: now, heartbeat: now, updated: now }).where(and(eq(tasks.id, id), eq(tasks.status, 'ready'))).returning().get();
  if (!task) return undefined;
  announce({ type: 'task', task });
  if (task.parent_id) syncStory(task.parent_id);
  return task;
}
export function deleteTask(id: string) {
  const gone = getTask(id);
  const touched = [...storyTasks(id), ...releaseTasks(id), ...waitingOn(id)].map((t) => t.id);
  const now = Date.now();
  orm.transaction((tx) => {
    tx.update(tasks).set({ updated: now }).where(eq(tasks.parent_id, id)).run();
    tx.delete(tasks).where(eq(tasks.id, id)).run();
    for (const other of waitingOn(id)) tx.update(tasks).set({ needs: JSON.stringify(taskNeeds(other).filter((x) => x !== id)), updated: now }).where(eq(tasks.id, other.id)).run();
    tx.delete(runs).where(eq(runs.task_id, id)).run();
  });
  for (const taskId of touched) { const task = getTask(taskId); if (task) announce({ type: 'task', task }); }
  if (gone?.parent_id) syncStory(gone.parent_id);
  announce({ type: 'task_deleted', id });
}
