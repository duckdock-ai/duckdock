import { z } from 'zod';
import { openTaskThread, taskThreadOf } from '../db.js';
import { conversationShown } from './chatShown.js';
import { define, personOf, run } from '../platform/command.js';
import { signedBy } from '../people/people.ee.js';
import { reach } from '../tasks/reach.js';
import { taskMessage } from '../tasks/taskCommands.js';
import { sendChat } from './chat.js';

export const taskTalk = define({
  name: 'task.talk',
  lead: 'never',
  effect: 'write',
  description: "Write in the thread of a task. While a step agent works on the task the message goes to that agent, as task.message does. Otherwise it goes to the lead agent in the writer's own thread about the task, with the task in context, and the lead answers there. Answers where it went (agent or lead) and, for the lead, the conversation_id of the thread.",
  input: z.object({ id: z.string(), text: z.string().trim().min(1), request_id: z.string().min(1) }),
  touches: ({ id }) => [{ kind: 'task', id, act: 'writes' }],
  run: (input, actor): { to: 'agent' | 'lead'; conversation_id: string | null } => {
    const task = reach(input.id, actor);
    if (task.status === 'running') {
      run(taskMessage, { id: task.id, text: input.text, request_id: input.request_id }, actor);
      return { to: 'agent', conversation_id: null };
    }
    const sender = personOf(actor);
    const thread = openTaskThread(task, signedBy(sender));
    sendChat(task.project_id, input.text, { sender, conversationId: thread.id, requestId: input.request_id });
    return { to: 'lead', conversation_id: thread.id };
  },
});

export const taskThread = define({
  name: 'task.thread',
  lead: 'never',
  effect: 'read',
  description: "The reader's own thread with the lead agent about a task: its messages, whether the lead is answering, its open question and its queue. A task nobody has talked about yet answers an empty thread with no conversation.",
  input: z.object({ id: z.string() }),
  run: (input, actor) => {
    const task = reach(input.id, actor);
    const thread = taskThreadOf(task.id, signedBy(personOf(actor)));
    return thread ? conversationShown(thread, actor) : { messages: [], busy: false, conversation: '' };
  },
});
