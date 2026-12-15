import type { Conversation } from '../db.js';

const told = new Map<string, Map<string, string>>();

export function changedContext(conversation: Pick<Conversation, 'id' | 'session_id' | 'resume_at'>, parts: Record<string, string>): string[] {
  if (!conversation.session_id || conversation.resume_at) told.delete(conversation.id);
  const known = told.get(conversation.id) ?? new Map<string, string>();
  told.set(conversation.id, known);
  return Object.entries(parts).flatMap(([key, text]) => {
    if (known.get(key) === text) return [];
    known.set(key, text);
    return text ? [text] : [];
  });
}

export const forgetTold = (conversationId: string): void => { told.delete(conversationId); };
