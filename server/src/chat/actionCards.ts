import { addChat } from '../db.js';
import type { LeadDid } from '../platform/command.js';
import type { LeadAction } from './action.shared.js';

export const actionCards = (projectId: string, conversationId: string) => ({ command, input, touches }: LeadDid): void => {
  const action: LeadAction = { command, title: typeof input.title === 'string' ? input.title : '', touches: touches.map(({ kind, id, act }) => ({ kind, id, act })) };
  addChat(projectId, 'action', JSON.stringify(action), { conversationId });
};
