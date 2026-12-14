import { getConversation, getTask, listMemory, pageSources, type MemoryEntry, type MemoryVersion } from '../db.js';
import type { ShownSource } from './pageSource.shared.js';

export function shownSource(v: Pick<MemoryVersion, 'origin' | 'author' | 'conversation_id' | 'message_id' | 'task_id' | 'ts'>): ShownSource {
  const conversation = v.conversation_id ? getConversation(v.conversation_id) : undefined;
  const task = v.task_id ? getTask(v.task_id) : undefined;
  return {
    origin: v.origin, author: v.author, ts: v.ts,
    conversation: conversation ? { id: conversation.id, title: conversation.title, message_id: v.message_id } : null,
    task: task ? { id: task.id, title: task.title } : null,
  };
}

export function sourcedPages(projectId: string): (MemoryEntry & { source: ShownSource | null })[] {
  const sources = pageSources(projectId);
  return listMemory(projectId).map((page) => { const v = sources.get(page.id); return { ...page, source: v ? shownSource(v) : null }; });
}
