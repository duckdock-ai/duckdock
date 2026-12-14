import { and, desc, eq, isNotNull, lte, ne, sql } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { redacted } from '../platform/redact.js';
import { orm } from './connection.js';
import './core.js';
import { deliveries, type Delivery, type DeliveryState } from './schema/index.js';

export type { Delivery, DeliveryState } from './schema/index.js';
type Change = Partial<Pick<Delivery, 'status' | 'attempts' | 'next_at' | 'external_id' | 'thread_id' | 'last_error' | 'maybe_repeat'>>;

const changed = () => announce({ type: 'state' });
export function addDelivery(row: Pick<Delivery, 'notice_id' | 'person' | 'kind' | 'connection' | 'channel' | 'text'>): Delivery | undefined {
  const now = Date.now();
  const added = orm.insert(deliveries).values({ ...row, text: redacted(row.text), status: 'pending', next_at: now, created: now, updated: now }).onConflictDoNothing().returning().get();
  if (added) changed();
  return added;
}
export const getDelivery = (id: number): Delivery | undefined => orm.select().from(deliveries).where(eq(deliveries.id, id)).get();
export function setDelivery(id: number, change: Change): Delivery | undefined {
  const row = orm.update(deliveries).set({ ...change, updated: Date.now() }).where(eq(deliveries.id, id)).returning().get();
  changed();
  return row;
}
export function claimDelivery(id: number, now: number): Delivery | undefined {
  const row = orm.update(deliveries).set({ status: 'sending', attempts: sql`${deliveries.attempts} + 1`, updated: now })
    .where(and(eq(deliveries.id, id), eq(deliveries.status, 'pending'), lte(deliveries.next_at, now))).returning().get();
  if (row) changed();
  return row;
}
export const dueDeliveries = (now: number): Delivery[] => orm.select().from(deliveries).where(and(eq(deliveries.status, 'pending'), lte(deliveries.next_at, now))).all();
export const nextDeliveryAt = (): number | null => orm.select({ at: sql<number | null>`MIN(${deliveries.next_at})`.mapWith(Number) }).from(deliveries).where(and(eq(deliveries.status, 'pending'), isNotNull(deliveries.next_at))).get()?.at ?? null;
export const deliveriesOf = (person: string | null, limit: number): Delivery[] => orm.select().from(deliveries).where(person ? eq(deliveries.person, person) : undefined).orderBy(desc(deliveries.id)).limit(limit).all();
export const lastSettledDelivery = (person: string): Delivery | undefined => orm.select().from(deliveries).where(and(eq(deliveries.person, person), ne(deliveries.status, 'pending'), ne(deliveries.status, 'sending'))).orderBy(desc(deliveries.id)).limit(1).get();
export function recoverSending(now: number): number {
  const found = orm.update(deliveries).set({ status: 'pending', maybe_repeat: 1, next_at: now, updated: now }).where(eq(deliveries.status, 'sending' satisfies DeliveryState)).returning({ id: deliveries.id }).all();
  if (found.length) changed();
  return found.length;
}
export const pendingOf = (person: string): Delivery[] => orm.select().from(deliveries).where(and(eq(deliveries.person, person), eq(deliveries.status, 'pending'))).all();
