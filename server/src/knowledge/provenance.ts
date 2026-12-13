import type { Signed } from '../db.js';
import type { Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';

export function signed(actor: Actor): Signed {
  if (actor.kind === 'operator') return { author: 'operator', origin: 'person' };
  if (actor.kind === 'lead') return { author: m().chatAgentName, origin: actor.reviewing ? 'review' : 'lead' };
  return { author: actor.name, origin: 'agent' };
}
