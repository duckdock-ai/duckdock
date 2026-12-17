import { getConversation, seesConversation, type Conversation } from '../db.js';
import { signedBy } from '../people/people.ee.js';
import { CommandError, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';

export function seenConversation(id: string, actor: Actor): Conversation | undefined {
  const conversation = getConversation(id);
  return conversation && seesConversation(conversation, signedBy(personOf(actor))) ? conversation : undefined;
}

export function ownConversation(id: string, actor: Actor): Conversation {
  const conversation = seenConversation(id, actor);
  if (!conversation) throw new CommandError('not_found', m().conversationMissing);
  if (conversation.person_id !== signedBy(personOf(actor))) throw new CommandError('forbidden', m().conversationNotYours);
  return conversation;
}
