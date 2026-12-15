import { and, asc, desc, eq, inArray, lt, ne } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { webhookDeliveries, webhooks, type Webhook, type WebhookDelivery } from './schema/index.js';

export type { Webhook, WebhookDelivery } from './schema/index.js';
export const HOOK_ACCEPTED = 'accepted';
const changed = () => announce({ type: 'state' });

export const listWebhooks = (projectId: string): Webhook[] => orm.select().from(webhooks).where(eq(webhooks.project_id, projectId)).orderBy(asc(webhooks.created)).all();
export const getWebhook = (id: string): Webhook | undefined => orm.select().from(webhooks).where(eq(webhooks.id, id)).get();
type Described = Pick<Webhook, 'project_id' | 'name' | 'title' | 'description' | 'pipeline_id' | 'agent_id'>;
export function putWebhook(hook: Described & { id?: string; secret?: string }): Webhook {
  const now = Date.now();
  const had = hook.id ? getWebhook(hook.id) : undefined;
  const { id, secret, ...described } = hook;
  const saved = had
    ? orm.update(webhooks).set({ ...described, ...(secret ? { secret, rotated: now } : {}) }).where(eq(webhooks.id, had.id)).returning().get()
    : orm.insert(webhooks).values({ ...described, id: id ?? newId(), secret: secret ?? '', created: now, rotated: now }).returning().get();
  if (!saved) throw new Error(`no webhook ${id ?? ''}`);
  changed();
  return saved;
}
export function deleteWebhook(id: string) { orm.delete(webhooks).where(eq(webhooks.id, id)).run(); changed(); }

export const hookDeliveriesOf = (webhookId: string, limit: number): WebhookDelivery[] => orm.select().from(webhookDeliveries).where(eq(webhookDeliveries.webhook_id, webhookId)).orderBy(desc(webhookDeliveries.id)).limit(limit).all();
export const hookDeliverySeen = (webhookId: string, delivery: string): boolean => !!orm.select({ id: webhookDeliveries.id }).from(webhookDeliveries)
  .where(and(eq(webhookDeliveries.webhook_id, webhookId), eq(webhookDeliveries.delivery, delivery), eq(webhookDeliveries.outcome, HOOK_ACCEPTED))).get();
export function noteHookDelivery(row: Omit<WebhookDelivery, 'id'>, keepRefused: number, acceptedSince: number): WebhookDelivery {
  const saved = orm.insert(webhookDeliveries).values(row).returning().get();
  if (!saved) throw new Error('delivery not kept');
  const refused = orm.select({ id: webhookDeliveries.id }).from(webhookDeliveries).where(and(eq(webhookDeliveries.webhook_id, row.webhook_id), ne(webhookDeliveries.outcome, HOOK_ACCEPTED))).orderBy(desc(webhookDeliveries.id)).all().slice(keepRefused).map((one) => one.id);
  if (refused.length) orm.delete(webhookDeliveries).where(inArray(webhookDeliveries.id, refused)).run();
  orm.delete(webhookDeliveries).where(and(eq(webhookDeliveries.webhook_id, row.webhook_id), eq(webhookDeliveries.outcome, HOOK_ACCEPTED), lt(webhookDeliveries.received, acceptedSince))).run();
  changed();
  return saved;
}

export const hookDeliveryTask = (id: number, taskId: string) => { orm.update(webhookDeliveries).set({ task_id: taskId }).where(eq(webhookDeliveries.id, id)).run(); changed(); };
