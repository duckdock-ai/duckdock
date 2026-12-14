import { z } from 'zod';
import { addDelivery, claimDelivery, deliveriesOf, dueDeliveries, getDelivery, getNotice, nextDeliveryAt, recoverSending, setDelivery, type Delivery, type Notice } from '../db.js';
import { onAnnounced } from '../platform/bus.js';
import { CommandError, define, mayManage, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { announce } from '../platform/lifecycle.js';
import { DAY_MS, MINUTE_MS, SECOND_MS } from '../platform/units.js';
import { notifySettingsOf, recipientsOf } from '../people/notifySettings.js';
import { sounds } from '../people/notify.shared.js';
import { noticeText, sendToChat, viewerFor } from './chatDelivery.js';
import { personKey } from '../people/notifySettings.js';

const RETRY_SECONDS = 30;
const RETRY_LATER_MINUTES = 2;
const RETRY_LAST_MINUTES = 10;
export const DELIVERY_BACKOFF_MS = [RETRY_SECONDS * SECOND_MS, RETRY_LATER_MINUTES * MINUTE_MS, RETRY_LAST_MINUTES * MINUTE_MS] as const;
export const DELIVERY_MAX_ATTEMPTS = 4;
export const DELIVERY_STALE_MS = DAY_MS;
const LISTED_MAX = 100;
const LISTED_DEFAULT = 20;

export const ownerOf = (actor: Actor): string => {
  if (actor.kind === 'agent') throw new CommandError('forbidden', m().notifyOwn);
  return personKey(personOf(actor));
};

let timer: ReturnType<typeof setTimeout> | undefined;
export function wakeDeliveries(): void {
  clearTimeout(timer);
  const next = nextDeliveryAt();
  if (next === null) { timer = undefined; return; }
  timer = setTimeout(() => { void deliverDue(); }, Math.min(Math.max(next - Date.now(), 0), DAY_MS));
}

export interface Enqueued { noticeId: number | null; person: string; kind: string; text: string }
export function enqueueDelivery(row: Enqueued): Delivery | undefined {
  const { chat } = notifySettingsOf(row.person);
  const added = addDelivery({ notice_id: row.noticeId, person: row.person, kind: row.kind, connection: chat.connection ?? '', channel: chat.channel ?? '', text: row.text });
  wakeDeliveries();
  return added;
}

function given(failed: Delivery, why: string): Delivery | undefined {
  const row = setDelivery(failed.id, { status: 'failed', next_at: null, last_error: why });
  announce('deliveryFailed', { id: failed.id, person: failed.person, kind: failed.kind });
  return row;
}

function stale(row: Delivery, now: number): string {
  const notice: Notice | undefined = row.notice_id === null ? undefined : getNotice(row.notice_id);
  if (notice?.closed) return m().deliveryNotCurrent;
  if (now - row.created > DELIVERY_STALE_MS) return m().deliveryTooOld;
  const { chat } = notifySettingsOf(row.person);
  return chat.connection === row.connection && chat.channel === row.channel ? '' : m().deliveryChannelOff;
}

export async function attemptDelivery(id: number, now = Date.now()): Promise<Delivery | undefined> {
  const claimed = claimDelivery(id, now);
  if (!claimed) return getDelivery(id);
  const why = stale(claimed, now);
  if (why) return given(claimed, why);
  const text = claimed.maybe_repeat ? `${claimed.text}\n${m().maybeRepeat}` : claimed.text;
  const sent = await sendToChat({ connection: claimed.connection, channel: claimed.channel }, text, viewerFor(claimed.person));
  if (!sent.problem) return setDelivery(claimed.id, { status: 'sent', next_at: null, last_error: null, external_id: sent.externalId, thread_id: sent.threadId });
  const wait = DELIVERY_BACKOFF_MS[claimed.attempts - 1];
  if (!sent.again || claimed.attempts >= DELIVERY_MAX_ATTEMPTS || wait === undefined) return given(claimed, sent.problem);
  return setDelivery(claimed.id, { status: 'pending', next_at: Date.now() + wait, last_error: sent.problem });
}

export async function deliverDue(now = Date.now()): Promise<void> {
  for (const row of dueDeliveries(now)) await attemptDelivery(row.id, now);
  wakeDeliveries();
}

export function recoverDeliveries(): void {
  recoverSending(Date.now());
  wakeDeliveries();
}

function deliver(notice: Notice) {
  if (notice.closed || notice.kind === 'digest') return;
  const now = new Date(notice.created);
  for (const person of recipientsOf(notice.people)) {
    if (sounds(notifySettingsOf(person), notice.kind, 'chat', now)) enqueueDelivery({ noticeId: notice.id, person, kind: notice.kind, text: noticeText(notice) });
  }
}
export const watchChatDelivery = () => onAnnounced({ notice: ({ notice }) => deliver(notice) });

export async function sendNow(row: Enqueued): Promise<Delivery | undefined> {
  const added = enqueueDelivery(row);
  return added ? attemptDelivery(added.id) : undefined;
}

const mayTouch = (row: Delivery, actor: Actor): boolean => row.person === ownerOf(actor) || mayManage(actor);

export const deliveryList = define({
  name: 'delivery.list', effect: 'read',
  description: 'The latest messages DuckDock sent to outside chats for a person, newest first: state (pending, sending, sent, failed), attempts, when the next try is, the reason it failed and the message and thread id the chat gave. Your own by default; another person needs manage.',
  input: z.object({ person: z.string().optional(), limit: z.number().int().min(1).max(LISTED_MAX).default(LISTED_DEFAULT) }),
  run: ({ person, limit }, actor) => {
    const own = ownerOf(actor);
    if (person && person !== own && !mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    return deliveriesOf(person ?? own, limit);
  },
});

export const deliveryRetry = define({
  name: 'delivery.retry', effect: 'write', lead: 'never', rules: 'free',
  description: 'Send a failed chat message again: it goes back to the queue with its attempts counted from zero. Your own, or any with manage.',
  input: z.object({ id: z.number().int() }),
  run: ({ id }, actor) => {
    const row = getDelivery(id);
    if (!row) throw new CommandError('not_found', m().deliveryMissing);
    if (!mayTouch(row, actor)) throw new CommandError('forbidden', m().needManage);
    if (row.status !== 'failed') return row;
    const again = setDelivery(id, { status: 'pending', attempts: 0, next_at: Date.now(), last_error: null });
    wakeDeliveries();
    return again;
  },
});
