import { z } from 'zod';
import type { Trigger } from '../db.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { connectionService, signedReply } from '../services/serviceCommands.js';
import { SHARED_ONLY } from '../services/connectionOwner.js';
import { eventOf } from '../services/serviceRegistry.js';
import { eventAgreed, eventRows, filledPath, refOf, type ServiceEvent } from '../services/services.shared.js';
import { freshAmong, type Polled } from './eventNews.js';

export const EVENT_POLL_MS = 60_000;
const REFUSAL_CHARS = 300;

export const isEventTrigger = (t: Pick<Trigger, 'event'>): boolean => t.event !== '';
export const triggerInputs = (t: Pick<Trigger, 'inputs'>): Record<string, string> => readJson(t.inputs, z.record(z.string(), z.string()), {});
export const triggerEvent = (t: Pick<Trigger, 'connection' | 'event'>): ServiceEvent | undefined => eventOf(connectionService(t.connection, SHARED_ONLY), refOf(t.event));

export function missingInput(event: ServiceEvent, inputs: Record<string, string>): string | undefined {
  return event.fields.find((field) => field.required && !inputs[field.id]?.trim())?.id;
}

export async function polled(t: Trigger): Promise<Polled | { problem: string }> {
  const event = triggerEvent(t);
  if (!event) return { problem: m().triggerNoEvent };
  const inputs = triggerInputs(t);
  const path = filledPath(event.path, inputs, event.whole);
  try {
    const reply = await signedReply({ connection: t.connection, viewer: SHARED_ONLY, product: refOf(t.event).product, method: 'GET', path });
    const held = readJson(reply.text, z.unknown(), null);
    if (!reply.ok || !eventAgreed(event, held)) return { problem: m().eventRefused(t.connection, reply.status, reply.text.slice(0, REFUSAL_CHARS)) };
    return freshAmong(eventRows(event, held), readJson(t.seen, z.array(z.string())) ?? null);
  } catch (e) { return { problem: m().eventRefused(t.connection, 0, e instanceof Error ? e.message : String(e)) }; }
}
