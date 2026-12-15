import { type AnySQLiteColumn, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { people } from './people.js';

export const apiTokens = sqliteTable('api_tokens', {
    id: text().primaryKey(),
    person_id: text().references((): AnySQLiteColumn => people.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    hash: text().notNull(),
    hint: text().notNull(),
    created: integer().notNull(),
    last_used: integer(),
}, (table) => [uniqueIndex('api_tokens_hash').on(table.hash)]);

export type ApiToken = typeof apiTokens.$inferSelect;
