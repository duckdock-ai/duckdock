import { getTask } from '../db.js';
import { CommandError, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';

export const reachableTask = (taskId: string, actor: Actor) => {
  const task = getTask(taskId);
  if (!task || (actor.kind === 'agent' && actor.taskId !== task.id)) throw new CommandError('not_found', m().taskNotFound);
  return task;
};
