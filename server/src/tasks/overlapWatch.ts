import { existsSync } from 'node:fs';
import { addEvent, getAgent, getProject, getTask, inputAdded, listTasks, noteTouched, setTask, taskTouched, type Task } from '../db.js';
import { changedPaths } from '../platform/git.js';
import { announce, when } from '../platform/lifecycle.js';
import { m } from '../platform/i18n.js';
import { steer, steerable } from '../flows/agentRun.js';
import { NOTE, noteTo } from '../flows/stepNotes.js';
import { isLive, overlapOf, overlapsOf, whereOf } from './overlap.js';
import { noteChangedDeclarations } from '../map/taskTouch.js';
import { routeIfAny } from '../flows/dispatcher.js';
import { PASS, stepType } from '../flows/steps.js';
import { STEP } from '../shapes/steps.shared.js';

const keepsLastRead = (): null => null;
const logged = (e: unknown) => { console.error('duckdock overlap watch failed:', e instanceof Error ? e.message : String(e)); };

const noteTarget = (task: Task): string => (task.stage_id ? routeIfAny(task)?.stages.find((stage) => stage.id === task.stage_id)?.name : undefined) ?? getAgent(task.agent_id)?.name ?? '';
function toAgent(task: Task, text: string): void {
  if (task.status === 'running' && steerable(task.id)) {
    setTask(task.id, { pending_input: inputAdded(task.id, text) }, false);
    steer(task.id);
    return;
  }
  const target = noteTarget(task);
  if (target) addEvent(task.id, NOTE, 'dock', text, { detail: noteTo(target) });
}
function tell(task: Task, other: Task, files: string): void {
  addEvent(task.id, 'system', 'dock', m().overlapFound(other.title, files));
  if (task.status === 'running' || task.status === 'ready') toAgent(task, m().overlapNote(other.title, files));
  announce('overlapFound', { taskId: task.id, other: other.id, title: other.title, files });
}

const changedAny = (one: Task, two: Task): boolean => taskTouched(one).files.length > 0 || taskTouched(two).files.length > 0;
function toldNow(task: Task, other: Task): void {
  noteTouched(task.id, { told: [...taskTouched(task).told, other.id] });
  noteTouched(other.id, { told: [...taskTouched(other).told, task.id] });
}

export function newPairs(given: Task): void {
  for (const pair of overlapsOf(given)) {
    const task = getTask(given.id) ?? given;
    const other = getTask(pair.b.id);
    if (!other || taskTouched(task).told.includes(other.id) || !changedAny(task, other)) continue;
    toldNow(task, other);
    const files = whereOf(pair);
    tell(getTask(task.id) ?? task, other, files);
    tell(getTask(other.id) ?? other, getTask(task.id) ?? task, files);
  }
}

async function reread(taskId: string): Promise<void> {
  const task = getTask(taskId);
  const project = task && getProject(task.project_id);
  if (!task?.worktree || !project || !existsSync(task.worktree)) return;
  const files = await changedPaths(project, task.worktree).catch(keepsLastRead);
  if (files === null) return;
  noteTouched(task.id, { files, at: Date.now() });
  await noteChangedDeclarations(project, task).catch(logged);
  const now = getTask(task.id);
  if (now) newPairs(now);
}

const BRINGS_BASE: readonly string[] = [STEP.sync, STEP.refresh];
const baseStepOf = (task: Task): string => routeIfAny(task)?.stages.find((stage) => BRINGS_BASE.includes(stage.kind))?.id ?? '';

export function landed(taskId: string): void {
  const task = getTask(taskId);
  if (!task) return;
  const others = listTasks().filter((other) => other.project_id === task.project_id && other.id !== task.id && !!other.worktree && isLive(other));
  for (const other of others) {
    const pair = overlapOf(other, task);
    if (!pair) continue;
    const files = whereOf(pair);
    addEvent(other.id, 'system', 'dock', m().baseMovedLine(task.title, files));
    announce('taskBehind', { taskId: other.id, landed: task.id, title: task.title, files, step: baseStepOf(other) });
  }
}

const landsBy = (kind: string, outcome: string): boolean => stepType(kind)?.merges === true && outcome === PASS;
export function watchOverlaps(): void {
  when('agentRunOver', ({ taskId }) => { reread(taskId).catch(logged); });
  when('stepFinished', ({ taskId, kind, outcome }) => {
    if (landsBy(kind, outcome)) landed(taskId);
    else reread(taskId).catch(logged);
  });
  when('filesTouched', ({ taskId }) => { const task = getTask(taskId); if (task) newPairs(task); });
}
