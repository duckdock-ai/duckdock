import { z } from 'zod';
import { getProject, touchedNodes } from '../db.js';
import { define } from '../platform/command.js';
import { reachableTask } from '../people/taskAccess.js';
import { mapIndexOf } from '../map/mapIndex.js';
import { changeReach } from '../map/changeReach.js';
import { overlapsOf } from './overlap.js';

export const taskCodeReach = define({
  name: 'task.code_reach',
  effect: 'read',
  description: "What a task's change reaches in the code: for each area it changes, how many declarations it changed, how many declarations outside the change call them directly and how many changed declarations no test reaches; and the running or queued tasks that change the same files, the same declarations, or code where one uses the other. It reads the project map of the base branch and the files the task has changed so far.",
  input: z.object({ task_id: z.string() }),
  run: async ({ task_id }, actor) => {
    const task = reachableTask(task_id, actor);
    const areas = getProject(task.project_id) ? changeReach(await mapIndexOf(task.project_id), touchedNodes(task.id)) : [];
    return { areas, overlaps: overlapsOf(task) };
  },
});
