import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projects } from './projects.js';
import { pullRequests } from './pulls.js';
import { tasks } from './tasks.js';

export const pullWatches = sqliteTable('pull_watches', {
    task_id: text().primaryKey().references(() => tasks.id, { onDelete: 'cascade' }),
    pull_id: text().notNull().references(() => pullRequests.id, { onDelete: 'cascade' }),
    started: integer().notNull(),
    until: integer().notNull(),
    ended: integer(),
    ended_why: text().notNull().default(''),
    stop: integer().notNull().default(0),
    checks_etag: text().notNull().default(''),
    checks_sha: text().notNull().default(''),
    base_etag: text().notNull().default(''),
    allow_sha: text().notNull().default(''),
    problems: text().notNull().default('[]'),
    pending: text().notNull().default('[]'),
    reacted: text().notNull().default('[]'),
}, (table) => [index('pull_watches_pull').on(table.pull_id)]);

export const reviewKinds = sqliteTable('review_kinds', {
    project_id: text().notNull().references(() => projects.id, { onDelete: 'cascade' }),
    kind: text().notNull(),
    pull_id: text().notNull().references(() => pullRequests.id, { onDelete: 'cascade' }),
    sample: text().notNull().default(''),
    ts: integer().notNull(),
}, (table) => [primaryKey({ columns: [table.project_id, table.kind, table.pull_id] })]);

export type PullWatchRow = typeof pullWatches.$inferSelect;
export type ReviewKindRow = typeof reviewKinds.$inferSelect;
