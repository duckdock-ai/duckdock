import type { Signed } from '../db.js';
import type { Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';

export function signed(actor: Actor): Signed {
  if (actor.kind === 'operator') return { author: 'operator', origin: 'person' };
  if (actor.kind === 'lead') return { author: m().chatAgentName, origin: actor.reviewing ? 'review' : 'lead', from: { conversation_id: actor.conversationId ?? null, message_id: actor.message?.() ?? null } };
  if (actor.kind === 'agent') return { author: actor.name, origin: 'agent', from: { task_id: actor.taskId } };
  return { author: actor.name, origin: 'agent' };
}
