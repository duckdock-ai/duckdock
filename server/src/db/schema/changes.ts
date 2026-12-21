import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const CHANGE_KINDS = ['do', 'undo', 'redo'] as const;
export type ChangeKindRow = (typeof CHANGE_KINDS)[number];

export const changes = sqliteTable('changes', {
    id: integer().primaryKey({ autoIncrement: true }),
    created: integer().notNull(),
    command: text().notNull(),
    effect: text().notNull(),
    kind: text().$type<ChangeKindRow>().notNull().default('do'),
    by: text().notNull(),
    by_name: text().notNull(),
    rows: text().notNull(),
    action: text(),
    trash: integer().notNull().default(0),
    reverts: integer(),
    reverted_by: integer(),
}, (table) => [index('changes_by').on(table.by, table.id), index('changes_created').on(table.created), index('changes_trash').on(table.trash)]);
export type ChangeRow = typeof changes.$inferSelect;
