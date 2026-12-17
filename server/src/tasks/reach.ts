import { getTask, type Task } from '../db.js';
import { CommandError, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';

export function reach(id: string, actor: Actor): Task {
  if (actor.kind === 'agent') throw new CommandError('forbidden', m().agentsDoNotChangeTasks);
  const task = getTask(id);
  if (!task) throw new CommandError('not_found', m().taskNotFound);
  return task;
}
