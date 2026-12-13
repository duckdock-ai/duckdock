import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const pluginState = sqliteTable('plugin_state', {
    plugin_id: text().notNull(),
    namespace: text().notNull(),
    key: text().notNull(),
    value: text().notNull(),
    created: integer().notNull(),
    expires: integer(),
}, (table) => [
  primaryKey({ columns: [table.plugin_id, table.namespace, table.key] }),
  index('plugin_state_expires').on(table.expires),
]);

export type PluginStateRow = typeof pluginState.$inferSelect;
