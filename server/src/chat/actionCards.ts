import { addChat, getChatMessage, getConversation, getTask, setChatText } from '../db.js';
import type { LeadDid, PersonRef } from '../platform/command.js';
import { actionOf, type LeadAction } from './action.shared.js';

const SHOWN_ONLY = 'opens';

const titleOf = (input: Record<string, unknown>): string => (typeof input.title === 'string' ? input.title : typeof input.name === 'string' ? input.name : '');
const namedFor = (conversationId: string, person: PersonRef | undefined): string => {
  const conversation = getConversation(conversationId);
  return person && conversation && (conversation.shared === 1 || conversation.person_id !== person.id) ? person.name : '';
};

export function actionCards(projectId: string, conversationId: string, person: PersonRef | undefined) {
  const open = new Map<string, number>();
  const by = namedFor(conversationId, person);
  return ({ command, input, touches }: LeadDid): void => {
    for (const { kind, id, act } of touches.filter((touch) => touch.act !== SHOWN_ONLY)) {
      const item = { command, title: titleOf(input) || (kind === 'task' ? getTask(id)?.title ?? '' : ''), id };
      const key = `${kind}:${act}`;
      const line = open.get(key);
      const was = line === undefined ? undefined : actionOf(getChatMessage(line)?.text ?? '');
      if (line !== undefined && was) {
        if (!was.items.some((one) => one.id === id)) setChatText(line, JSON.stringify({ ...was, items: [...was.items, item] } satisfies LeadAction));
        continue;
      }
      const card: LeadAction = { kind, act, items: [item], by };
      open.set(key, addChat(projectId, 'action', JSON.stringify(card), { conversationId }).id);
    }
  };
}
