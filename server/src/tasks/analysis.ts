import { z } from 'zod';
import { getProject, getTask, updateProject, type Task } from '../db.js';
import { CommandError, define, run as execute } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { isFinished, isStanding } from '../shapes/progress.shared.js';
import { taskCreate, taskUpdate } from './taskCommands.js';

const underWay = (task: Task | undefined): task is Task => !!task && !isFinished(task.status) && !task.archived;

export const projectAnalyse = define({
  name: 'project.analyse',
  effect: 'write',
  description: 'Hand the review of a project to an agent: one task, started at once, that finds the riskiest places of the repository and describes each with a small model; DuckDock checks the models and draws them on the project review page. While such a task is unfinished it is returned instead of a second one, and when it stands still it is started again.',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }, actor): Task => {
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    const open = project.analysis_task ? getTask(project.analysis_task) : undefined;
    if (underWay(open)) return isStanding(open.status) ? execute(taskUpdate, { id: open.id, status: 'ready' }, actor) : open;
    const task = execute(taskCreate, { project_id, title: m().analysisTitle, description: m().analysisText, start: true }, actor);
    updateProject(project_id, { analysis_task: task.id });
    return task;
  },
});
