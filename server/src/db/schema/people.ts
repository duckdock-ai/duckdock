import { type AnySQLiteColumn, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const people = sqliteTable('people', {
    id: text().primaryKey(),
    name: text().notNull(),
    role: text().notNull(),
    created: integer().notNull(),
    last_seen: integer().notNull().default(0),
    disabled: integer().notNull().default(0),
    pending: integer().notNull().default(0),
});

export const sessions = sqliteTable('sessions', {
    hash: text().primaryKey(),
    person_id: text().notNull().references((): AnySQLiteColumn => people.id, { onDelete: 'cascade' }),
    created: integer().notNull(),
    expires: integer().notNull(),
});

export const browserKeys = sqliteTable('browser_keys', {
    hash: text().primaryKey(),
    created: integer().notNull(),
    expires: integer().notNull(),
    id: text().notNull().default(''),
    last_used: integer().notNull().default(0),
});

export const invites = sqliteTable('invites', {
    id: text().primaryKey(),
    hash: text().notNull(),
    role: text().notNull(),
    note: text().notNull().default(''),
    by: text().notNull().default(''),
    created: integer().notNull(),
    expires: integer().notNull(),
    used: integer(),
    person_id: text(),
    trusted: integer().notNull().default(0),
});

export const peopleLog = sqliteTable('people_log', {
    id: integer().primaryKey({ autoIncrement: true }),
    ts: integer().notNull(),
    by: text().notNull(),
    action: text().notNull(),
    subject: text().notNull(),
    detail: text().notNull(),
});

export const accessKeys = sqliteTable('access_keys', {
    hash: text().primaryKey(),
    person_id: text().notNull().unique().references((): AnySQLiteColumn => people.id, { onDelete: 'cascade' }),
    created: integer().notNull(),
});

export const notifySettings = sqliteTable('notify_settings', {
    person: text().primaryKey(),
    kinds: text().notNull().default('{}'),
    quiet: text().notNull().default('{}'),
    chat: text().notNull().default('{}'),
    digest: text().notNull().default('{}'),
    digest_sent: integer(),
    updated: integer().notNull(),
});

export type Person = typeof people.$inferSelect;
export type Session = typeof sessions.$inferSelect;
export type BrowserKey = typeof browserKeys.$inferSelect;
export type Invite = typeof invites.$inferSelect;
export type NotifySettingsRow = typeof notifySettings.$inferSelect;
export type PeopleLogEntry = typeof peopleLog.$inferSelect;

export const snoozes = sqliteTable('snoozes', {
    person_id: text().notNull(),
    kind: text().notNull(),
    item: text().notNull(),
    project_id: text().notNull().default(''),
    until: integer().notNull(),
    created: integer().notNull(),
}, (table) => [primaryKey({ columns: [table.person_id, table.kind, table.item] })]);
export type SnoozeRow = typeof snoozes.$inferSelect;
