import { present } from '../platform/present.shared.js';
import { z } from 'zod';
import { addChat, createConversation, epicTasks, movedBy, moverName, openTaskThread, setTask, updateConversation, type Status, type Task } from '../db.js';
import { signedBy } from '../people/people.ee.js';
import { CommandError, define, personOf, type Actor } from '../platform/command.js';
import { queueChanged } from '../platform/lifecycle.js';
import { m } from '../platform/i18n.js';
import { noteDecided } from '../people/attention.js';
import { moveOf, stopRunning } from './taskCommands.js';
import { reach } from './reach.js';
import { eachTask, touchedTasks, type BulkResult } from './taskBulk.js';

const MAX_DISCUSSED = 100;
const PARKED: Partial<Record<Status, Status>> = { running: 'blocked', ready: 'backlog' };

function hold(task: Task, actor: Actor): void {
  if (task.kind === 'epic') throw new CommandError('invalid', m().epicFollows(epicTasks(task.id).length));
  const to = PARKED[task.status];
  if (!to) return;
  stopRunning(task, actor);
  movedBy(task.id, moveOf(actor, m().whyDiscuss), () => setTask(task.id, { status: to, activity: '' }));
}

function threadFor(tasks: Task[], projectId: string, person: string): string {
  const [only] = tasks;
  if (only && tasks.length === 1) return openTaskThread(only, person).id;
  const made = createConversation(projectId, person);
  updateConversation(made.id, { title: m().discussMany(tasks.length) });
  return made.id;
}

export const taskDiscuss = define({
  name: 'task.discuss',
  effect: 'write',
  description: 'Stop tasks to talk them over with the person: a running task is stopped and keeps its worktree, branch and session; a queued one goes back to the backlog; the others stay where they are. Opens one thread for them with a first line saying why (for one task, the thread this person keeps about it), and answers its conversation_id and one result per id. Moving a task back to the queue (task.update status "ready") continues it from where it stopped.',
  input: z.object({ ids: z.array(z.string()).min(1).max(MAX_DISCUSSED).describe('Ids of the tasks to stop and talk over, all from one project.') }),
  run: (input, actor): { conversation_id: string; line_id: number; results: BulkResult[] } => {
    const tasks = [...new Set(input.ids)].map((id) => reach(id, actor));
    const projectId = tasks[0]?.project_id ?? '';
    if (tasks.some((task) => task.project_id !== projectId)) throw new CommandError('invalid', m().discussOneProject);
    const results = tasks.map((task) => eachTask(task.id, () => hold(task, actor)));
    queueChanged();
    const talked = tasks.filter((task) => results.some((r) => r.id === task.id && r.ok));
    const conversationId = threadFor(talked.length ? talked : tasks, projectId, signedBy(personOf(actor)));
    const line = m().discussLine(moverName(moveOf(actor, '')), (talked.length ? talked : tasks).map((task) => task.title));
    noteDecided(conversationId, line);
    const said = addChat(projectId, 'system', line, { conversationId });
    return { conversation_id: conversationId, line_id: present(said, 'the discussion line').id, results };
  },
  touches: (_, { results }) => touchedTasks(results),
});
