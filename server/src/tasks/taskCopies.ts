import { existsSync } from 'node:fs';
import { z } from 'zod';
import { addEvent, getProject, getTask, listProjects, listTasks, setTask, type Project, type Task } from '../db.js';
import { sharesCopy } from '../flows/joinStep.js';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { bytesOf } from '../platform/diskUse.js';
import { removeWorktree, SNAPSHOT_DAYS, snapshotWorktree } from '../platform/git.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { queueChanged } from '../platform/lifecycle.js';
import { DAY_MS } from '../platform/units.js';
import { keepsCopies } from '../shapes/copies.shared.js';
import { signed } from './taskCommands.js';

const FINISHED = 'done';

export interface TaskCopy { task_id: string; title: string; status: string; bytes: number; finished: boolean; uncommitted: boolean }

const ownCopy = (task: Task): task is Task & { worktree: string } => task.worktree !== null && !sharesCopy(task);
const copiesOf = (projectId: string) => listTasks().filter((task) => task.project_id === projectId).filter(ownCopy);
const finished = (task: Task) => task.status === FINISHED;

const unreadableCountsAsWork = (): string => '?';

export async function uncommitted(worktree: string): Promise<boolean> {
  return (await git(worktree, 'status', '--porcelain').catch(unreadableCountsAsWork)).trim() !== '';
}

const stillDue = (seen: Task & { worktree: string }): boolean => {
  const now = getTask(seen.id);
  return !!now && ownCopy(now) && finished(now) && now.updated === seen.updated && now.worktree === seen.worktree;
};

async function forget(project: Project, task: Task): Promise<void> {
  await removeWorktree(project, task);
  await git(project.repo_path, 'worktree', 'prune').catch(() => '');
  setTask(task.id, { worktree: null }, false);
}

export async function taskCopies(projectId: string): Promise<{ bytes: number; copies: TaskCopy[] }> {
  const present = copiesOf(projectId).filter((task) => existsSync(task.worktree));
  const copies = await Promise.all(present.map(async (task) => ({ task_id: task.id, title: task.title, status: task.status, bytes: await bytesOf(task.worktree), finished: finished(task), uncommitted: await uncommitted(task.worktree) })));
  return { bytes: copies.reduce((sum, one) => sum + one.bytes, 0), copies };
}

export async function removeFinishedCopies(now = Date.now()): Promise<void> {
  for (const project of listProjects()) {
    if (keepsCopies(project.copy_days)) continue;
    const due = copiesOf(project.id).filter((task) => finished(task) && now - task.updated >= project.copy_days * DAY_MS);
    for (const task of due) {
      if (existsSync(task.worktree) && await uncommitted(task.worktree)) continue;
      if (!stillDue(task)) continue;
      const gone = await forget(project, task).then(() => true, () => false);
      if (gone) addEvent(task.id, 'system', 'dock', m().copyRemovedDone(project.copy_days));
    }
  }
  queueChanged();
}

const manage = (actor: Actor) => { if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage); };
const projectOf = (id: string): Project => { const project = getProject(id); if (!project) throw new CommandError('not_found', m().projectMissing); return project; };

export const projectCopies = define({
  name: 'project.copies',
  effect: 'read',
  description: 'The working copies of a project\'s tasks on this machine: for each its task, its size in bytes with the folders git ignores (dependencies, build output), whether the task is finished and whether the copy holds uncommitted work; and the total. A finished task\'s copy is removed copy_days after it is done (a project setting; keep: never by age); a copy with uncommitted work stays until project.copies_clean.',
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }) => { projectOf(project_id); return taskCopies(project_id); },
});

export const projectCopiesClean = define({
  name: 'project.copies_clean',
  effect: 'destructive',
  description: 'Remove now the working copies of every finished task of a project, with what git ignores in them. Uncommitted work in a copy is first kept as a snapshot (snapshot.list); the branches stay. Copies of tasks that are not finished are left alone.',
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }, actor): Promise<{ removed: number; bytes: number }> => {
    manage(actor);
    const project = projectOf(project_id);
    let removed = 0;
    let bytes = 0;
    for (const task of copiesOf(project_id).filter(finished)) {
      const size = await bytesOf(task.worktree);
      const saved = await snapshotWorktree(project, task);
      await forget(project, task);
      addEvent(task.id, 'system', signed(actor), m().copyRemovedByPerson(signed(actor), saved ? SNAPSHOT_DAYS : 0));
      removed += 1;
      bytes += size;
    }
    queueChanged();
    return { removed, bytes };
  },
});
