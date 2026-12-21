import { and, asc, eq, isNotNull, isNull, like, ne } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { announce as told } from '../platform/lifecycle.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { events, runs, tasks, type Status, type Task, type TaskKind } from './schema/index.js';
import { taskNeeds, taskReport, waitEnds, type TaskReport } from '../shapes/pipeline.shared.js';
import { taskTouched, type Touched } from '../shapes/touched.shared.js';
import { MOVER, STATUS_EVENT } from '../shapes/taskMoves.shared.js';
import { epicState, shownState } from '../shapes/taskStates.shared.js';
import { m } from '../platform/i18n.js';
import { redacted } from '../platform/redact.js';

export { taskTouched, type Touched } from '../shapes/touched.shared.js';
export { BRIEF_FIELDS, taskBrief, taskCriteria, taskNeeds, taskReport, type BriefField, type Criterion, type TaskBrief, type TaskReport } from '../shapes/pipeline.shared.js';

type TaskChange = Partial<Omit<Task, 'id'>>;

export function addEvent(taskId: string, kind: string, actor: string, text: string, more: { runId?: string | null; detail?: string } = {}) {
  const runId = more.runId ?? null;
  const detail = more.detail ?? '';
  const event = orm.insert(events).values({ task_id: taskId, run_id: runId, ts: Date.now(), kind, actor, text: redacted(text), detail: redacted(detail) }).returning().get();
  announce({ type: 'event', event });
  return event;
}

export interface Mover { by: string; why: string; skips?: boolean; person?: boolean; behalf?: string }
const movers = new Map<string, Mover>();
export function movedBy<T>(taskId: string, mover: Mover, work: () => T): T {
  if (movers.has(taskId)) return work();
  movers.set(taskId, mover);
  try { return work(); } finally { movers.delete(taskId); }
}
export const moveTask = (id: string, why: string, change: TaskChange): Task | undefined => movedBy(id, { by: MOVER.dock, why }, () => setTask(id, change));
const BY_DOCK: Mover = { by: MOVER.dock, why: '' };
export function moverName(mover: Mover): string {
  if (mover.by === MOVER.dock) return m().moverDock;
  if (mover.by === MOVER.lead) return mover.behalf ? m().moverLeadFor(mover.behalf) : m().moverLead;
  return mover.by === MOVER.person ? m().moverPerson : mover.by;
}
function noteMove(task: Task, from: Status, given?: Mover) {
  const mover = given ?? movers.get(task.id) ?? BY_DOCK;
  if (!given) movers.delete(task.id);
  const skips = mover.skips === true;
  const person = mover.person === true;
  const names = m().statusNames;
  const to = shownState(task);
  addEvent(task.id, STATUS_EVENT, mover.by, m().statusMoved(moverName(mover), names[from], names[to], mover.why, skips), { detail: JSON.stringify({ from, to, by: mover.by, why: mover.why, skips, person, ...(mover.behalf ? { behalf: mover.behalf } : {}) }) });
  told('taskMoved', { taskId: task.id, from, to, by: mover.by });
}

export const listTasks = (): Task[] => orm.select().from(tasks).orderBy(asc(tasks.updated)).all();
export const projectTasks = (projectId: string): Task[] => orm.select().from(tasks).where(eq(tasks.project_id, projectId)).orderBy(asc(tasks.updated)).all();
export const getTask = (id: string): Task | undefined => orm.select().from(tasks).where(eq(tasks.id, id)).get();
export function noteTouched(taskId: string, change: Partial<Touched>): Touched | null {
  const task = getTask(taskId);
  if (!task) return null;
  const next = { ...taskTouched(task), ...change };
  setTask(taskId, { touched: JSON.stringify(next) }, false);
  return next;
}
export function noteReport(taskId: string, part: TaskReport) {
  const task = getTask(taskId);
  if (task) setTask(taskId, { report: JSON.stringify({ ...taskReport(task), ...part }) }, false);
}
export const epicTasks = (epicId: string): Task[] => orm.select().from(tasks).where(eq(tasks.parent_id, epicId)).orderBy(asc(tasks.created)).all();
export const releaseTasks = (releaseId: string): Task[] => orm.select().from(tasks).where(eq(tasks.release_id, releaseId)).orderBy(asc(tasks.created)).all();
export const waitingOn = (id: string): Task[] => orm.select().from(tasks).where(like(tasks.needs, `%"${id}"%`)).all();
const FOLLOWED: Status[] = ['backlog', 'done'];
function syncEpic(epicId: string) {
  const epic = getTask(epicId);
  if (!epic) return;
  const state = epicState(epicTasks(epicId));
  const status: Status = state === 'done' ? 'done' : state && FOLLOWED.includes(epic.status) ? 'backlog' : epic.status;
  if (state === epic.epic_state && status === epic.status) return;
  movedBy(epic.id, { by: MOVER.dock, why: m().whyEpicFollows }, () => setTask(epic.id, { epic_state: state, status }));
}
export const waitsFor = (task: Pick<Task, 'needs' | 'stage_id'>): Task[] => taskNeeds(task).map((id) => getTask(id)).filter((t): t is Task => !!t && !waitEnds(task, t));
export const readyTasks = (projectId: string): Task[] =>
  orm.select().from(tasks).where(and(eq(tasks.project_id, projectId), eq(tasks.status, 'ready'), eq(tasks.kind, 'task'))).orderBy(asc(tasks.updated)).all();
export const runningTasks = (projectId: string): Task[] => orm.select().from(tasks).where(and(eq(tasks.project_id, projectId), eq(tasks.status, 'running'))).all();
export function createTask(t: { project_id: string; title: string; description?: string; agent_id?: string | null; pipeline_id?: string | null; kind?: TaskKind; parent_id?: string | null; author?: string; origin?: string }): Task {
  const now = Date.now();
  const task = orm.insert(tasks).values({ id: newId(), project_id: t.project_id, title: t.title, description: t.description ?? '', agent_id: t.agent_id ?? null, pipeline_id: t.pipeline_id ?? null, created: now, updated: now, kind: t.kind ?? 'task', parent_id: t.parent_id ?? null, author: t.author ?? '', origin: t.origin ?? '' }).returning().get();
  if (t.parent_id) syncEpic(t.parent_id);
  announce({ type: 'task', task });
  told('taskCreated', { taskId: task.id });
  return task;
}
const movesEpic = (f: TaskChange) => f.status !== undefined || f.parent_id !== undefined || f.archived !== undefined;
const movesShown = (f: TaskChange) => f.status !== undefined || f.parent_id !== undefined || f.epic_state !== undefined;
export function setTask(id: string, f: TaskChange, touch = true): Task | undefined {
  const was = movesShown(f) ? getTask(id) : undefined;
  const left = f.parent_id === undefined ? null : was?.parent_id ?? null;
  const change = touch ? { ...f, updated: Date.now() } : f;
  if (Object.keys(change).length) orm.update(tasks).set(change).where(eq(tasks.id, id)).run();
  const task = getTask(id);
  if (task && was && shownState(was) !== shownState(task)) noteMove(task, shownState(was));
  if (task) announce({ type: 'task', task });
  if (left && left !== task?.parent_id) syncEpic(left);
  if (task?.parent_id && movesEpic(f)) syncEpic(task.parent_id);
  return task;
}
export function claimTask(id: string, activity: string): Task | undefined {
  const now = Date.now();
  const task = orm.update(tasks).set({ status: 'running', activity, run_started: now, heartbeat: now, updated: now, run_token: newId() }).where(and(eq(tasks.id, id), eq(tasks.status, 'ready'), eq(tasks.run_token, NO_RUN))).returning().get();
  if (!task) return undefined;
  noteMove(task, 'ready', BY_DOCK);
  announce({ type: 'task', task });
  if (task.parent_id) syncEpic(task.parent_id);
  return task;
}
export const NO_RUN = '';
export interface RunHold { token: string; stage_id: string | null }
export function stillHeld(id: string, hold: RunHold): boolean {
  const status: Status = hold.token === NO_RUN ? 'review' : 'running';
  return !!orm.update(tasks).set({ heartbeat: Date.now() }).where(and(eq(tasks.id, id), eq(tasks.status, status), eq(tasks.run_token, hold.token), hold.stage_id === null ? isNull(tasks.stage_id) : eq(tasks.stage_id, hold.stage_id))).returning({ id: tasks.id }).get();
}
export function releaseRun(id: string, token: string): void {
  if (token !== NO_RUN) orm.update(tasks).set({ run_token: NO_RUN }).where(and(eq(tasks.id, id), eq(tasks.run_token, token))).run();
}
export function claimWaiting(id: string): Task | undefined {
  const now = Date.now();
  return orm.update(tasks).set({ wake: null, heartbeat: now, updated: now, run_token: newId() }).where(and(eq(tasks.id, id), eq(tasks.status, 'running'), eq(tasks.run_token, NO_RUN), isNotNull(tasks.wake))).returning().get();
}
export const releaseAllRuns = (): void => { orm.update(tasks).set({ run_token: NO_RUN }).where(ne(tasks.run_token, NO_RUN)).run(); };

const INPUT_GAP = '\n\n';
export const joinedInput = (...parts: string[]): string => parts.map((part) => part.trim()).filter(Boolean).join(INPUT_GAP);
export const inputAdded = (id: string, text: string): string => joinedInput(getTask(id)?.pending_input ?? '', text);
export function inputLeft(id: string, taken: string): string {
  const now = getTask(id)?.pending_input ?? '';
  return taken && now.startsWith(taken) ? now.slice(taken.length).trim() : now;
}

export function deleteTask(id: string) {
  const gone = getTask(id);
  const touched = [...epicTasks(id), ...releaseTasks(id), ...waitingOn(id)].map((t) => t.id);
  const now = Date.now();
  orm.transaction((tx) => {
    tx.update(tasks).set({ updated: now }).where(eq(tasks.parent_id, id)).run();
    tx.delete(tasks).where(eq(tasks.id, id)).run();
    for (const other of waitingOn(id)) tx.update(tasks).set({ needs: JSON.stringify(taskNeeds(other).filter((x) => x !== id)), updated: now }).where(eq(tasks.id, other.id)).run();
    tx.delete(runs).where(eq(runs.task_id, id)).run();
  });
  for (const taskId of touched) { const task = getTask(taskId); if (task) announce({ type: 'task', task }); }
  if (gone?.parent_id) syncEpic(gone.parent_id);
  announce({ type: 'task_deleted', id });
}
