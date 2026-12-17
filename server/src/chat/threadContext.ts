import { getTask, listChat, taskThreadOf, type Conversation } from '../db.js';
import { m } from '../platform/i18n.js';

const THREAD_LINES_SHOWN = 12;
const THREAD_LINE_CHARS = 300;

export function threadLine(conversation: Pick<Conversation, 'task_id'>): string {
  const task = conversation.task_id ? getTask(conversation.task_id) : undefined;
  return task ? m().leadTaskThread(task.title, task.id) : '';
}

export function threadSaid(taskId: string, personId: string): string[] {
  const thread = taskThreadOf(taskId, personId);
  if (!thread) return [];
  return listChat(thread.id).filter((line) => line.role === 'user' || line.role === 'agent').slice(-THREAD_LINES_SHOWN).map((line) => {
    const said = line.text.replace(/\s+/g, ' ');
    return `[${line.role === 'user' ? 'person' : 'you'}] ${said.length > THREAD_LINE_CHARS ? `${said.slice(0, THREAD_LINE_CHARS)}…` : said}`;
  });
}
