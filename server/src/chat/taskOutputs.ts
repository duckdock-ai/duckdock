import { z } from 'zod';
import { getProject, taskDiagrams, taskPages, type Task } from '../db.js';
import { define } from '../platform/command.js';
import { taskChanges } from '../platform/git.js';
import { deliveredOf } from '../platform/merge.shared.js';
import type { TaskOutputs } from './outputs.shared.js';
import { reach } from '../tasks/reach.js';

const MAX_TASKS = 50;

async function changedFiles(task: Task): Promise<string[]> {
  const delivered = deliveredOf(task.delivered);
  if (delivered) return delivered.files.map((file) => file.path);
  const project = getProject(task.project_id);
  return project ? ((await taskChanges(project, task)) ?? []).map((change) => change.path) : [];
}

async function outputsOf(task: Task): Promise<TaskOutputs> {
  const pages = [...taskPages(task.id), ...taskDiagrams(task.id)].filter((page) => page.status === 'active').map((page) => ({ id: page.id, title: page.title, kind: page.kind }));
  return { pages, files: await changedFiles(task) };
}

export const taskOutputs = define({
  name: 'task.outputs',
  effect: 'read',
  description: 'What tasks produced, by task id: the knowledge pages and diagrams each task wrote, and the files that really changed, as paths in the project: from git, the changes of the working copy, or what was merged once the work is delivered. A file an agent tried to write without changing it is not listed.',
  input: z.object({ ids: z.array(z.string()).max(MAX_TASKS) }),
  run: async ({ ids }, actor): Promise<Record<string, TaskOutputs>> => {
    const tasks = ids.map((id) => reach(id, actor));
    return Object.fromEntries(await Promise.all(tasks.map(async (task): Promise<[string, TaskOutputs]> => [task.id, await outputsOf(task)])));
  },
});
