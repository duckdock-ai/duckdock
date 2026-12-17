import { getConversation, seesConversation } from '../db.js';
import { conversationOf } from '../platform/stream.shared.js';

const personOfEvent = (event: object): string | null => ('type' in event && event.type === 'chat_cleared' && 'person' in event && typeof event.person === 'string' ? event.person : null);

export function mayWatch(event: object, viewer: string): boolean {
  const person = personOfEvent(event);
  if (person !== null) return person === viewer;
  const id = conversationOf(event);
  if (id === null) return true;
  const conversation = getConversation(id);
  return !conversation || seesConversation(conversation, viewer);
}
