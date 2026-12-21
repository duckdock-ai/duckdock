import { existsSync } from 'node:fs';
import { addEvent, getProject, getTask, inputAdded, noteTouched, setTask, taskTouched, type Task } from '../db.js';
import { changedPaths } from '../platform/git.js';
import { announce, when } from '../platform/lifecycle.js';
import { m } from '../platform/i18n.js';
import { steer } from '../flows/agentRun.js';
import { overlapsOf } from './overlap.js';

const keepsLastRead = (): null => null;
const logged = (e: unknown) => { console.error('duckdock overlap watch failed:', e instanceof Error ? e.message : String(e)); };

function tell(task: Task, other: Task, files: string): void {
  addEvent(task.id, 'system', 'dock', m().overlapFound(other.title, files));
  if (task.status === 'running' || task.status === 'ready') {
    setTask(task.id, { pending_input: inputAdded(task.id, m().overlapNote(other.title, files)) }, false);
    if (task.status === 'running') steer(task.id);
  }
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
    const files = pair.where.join(', ');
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
  const now = getTask(task.id);
  if (now) newPairs(now);
}

export function watchOverlaps(): void {
  when('agentRunOver', ({ taskId }) => { reread(taskId).catch(logged); });
  when('stepFinished', ({ taskId }) => { reread(taskId).catch(logged); });
  when('filesTouched', ({ taskId }) => { const task = getTask(taskId); if (task) newPairs(task); });
}
