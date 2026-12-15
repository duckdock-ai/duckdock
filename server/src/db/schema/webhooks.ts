import { type AnySQLiteColumn, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';

export const webhooks = sqliteTable('webhooks', {
    id: text().primaryKey(),
    project_id: projectId(),
    name: text().notNull(),
    secret: text().notNull(),
    title: text().notNull(),
    description: text().notNull().default(''),
    pipeline_id: text(),
    agent_id: text(),
    created: integer().notNull(),
    rotated: integer().notNull(),
});

export const webhookDeliveries = sqliteTable('webhook_deliveries', {
    id: integer().primaryKey({ autoIncrement: true }),
    webhook_id: text().notNull().references((): AnySQLiteColumn => webhooks.id, { onDelete: 'cascade' }),
    delivery: text().notNull(),
    received: integer().notNull(),
    outcome: text().notNull(),
    kind: text().notNull().default(''),
    task_id: text(),
}, (table) => [
  index('webhook_deliveries_hook').on(table.webhook_id, table.received),
  index('webhook_deliveries_seen').on(table.webhook_id, table.delivery),
]);

export type Webhook = typeof webhooks.$inferSelect;
export type WebhookDelivery = typeof webhookDeliveries.$inferSelect;
