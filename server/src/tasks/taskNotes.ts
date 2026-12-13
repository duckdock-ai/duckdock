import { z } from 'zod';
import { addEvent, getAgent, getTask, type Task } from '../db.js';
import { CommandError, actorName, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { flowOf } from '../flows/flow.js';
import { NOTE, noteTo } from '../flows/stepNotes.js';
import { reach } from './reach.js';

const MAX_NOTE_CHARS = 4000;
function noteTargets(task: Task): string[] {
  const stages = (flowOf(task)?.stages ?? []).flatMap((stage) => [stage, ...(stage.members ?? [])]);
  const agents = [...stages.map((stage) => stage.agent_id), task.agent_id ?? ''].flatMap((id) => getAgent(id)?.name ?? []);
  return [...new Set([...stages.map((stage) => stage.name), ...agents])];
}
export const taskNote = define({
  name: 'task.note',
  effect: 'write',
  description: 'Leave a note for one of a task\'s steps or agents, named as its pipeline names them: it is given the note once, the next time it runs. For what a later step must know beyond your result.',
  input: z.object({ task_id: z.string(), to: z.string().trim().min(1), text: z.string().trim().min(1).max(MAX_NOTE_CHARS) }),
  run: ({ task_id, to, text }, actor) => {
    const own = getTask(task_id);
    const task = actor.kind === 'agent' && own && actor.taskId === own.id ? own : reach(task_id, actor);
    const names = noteTargets(task);
    const target = names.find((name) => name.toLowerCase() === to.toLowerCase());
    if (!target) throw new CommandError('invalid', m().noteTargetUnknown(to, names.join(', ')));
    addEvent(task.id, NOTE, actorName(actor), text, { detail: noteTo(target) });
    return { to: target };
  },
});
