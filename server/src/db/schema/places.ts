import { integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const PLACE_IDLE_MINUTES = 30;
export const LOCAL_PLACE = 'local';
export type PlaceLifetime = 'task' | 'place';
export type PlaceState = 'ok' | 'unreachable' | 'unknown';

export const places = sqliteTable('places', {
    id: text().primaryKey(),
    name: text().notNull(),
    kind: text().notNull(),
    settings: text().notNull().default('{}'),
    secret: text(),
    lifetime: text().$type<PlaceLifetime>().notNull().default('task'),
    idle_minutes: integer().notNull().default(PLACE_IDLE_MINUTES),
    state: text().$type<PlaceState>().notNull().default('unknown'),
    checked: integer(),
    detail: text(),
    created: integer().notNull(),
    updated: integer().notNull(),
}, (t) => [uniqueIndex('places_name').on(t.name)]);
export type PlaceRow = typeof places.$inferSelect;
