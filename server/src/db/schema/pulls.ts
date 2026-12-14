import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { tasks } from './tasks.js';

export const pullRequests = sqliteTable('pull_requests', {
    id: text().primaryKey(),
    host: text().notNull(),
    site: text().notNull(),
    repo: text().notNull(),
    number: integer().notNull(),
    node_id: text().notNull().default(''),
    title: text().notNull().default(''),
    url: text().notNull().default(''),
    author: text().notNull().default(''),
    author_bot: integer().notNull().default(0),
    state: text().notNull().default('open'),
    head_ref: text().notNull().default(''),
    head_repo: text().notNull().default(''),
    head_sha: text().notNull().default(''),
    base_ref: text().notNull().default(''),
    can_modify: integer().notNull().default(0),
    labels: text().notNull().default('[]'),
    review: text().notNull().default(''),
    review_requested: text().notNull().default('[]'),
    checks: text().notNull().default(''),
    checks_counts: text().notNull().default('{}'),
    comments: integer().notNull().default(0),
    threads_open: integer().notNull().default(0),
    additions: integer().notNull().default(0),
    deletions: integer().notNull().default(0),
    files: integer().notNull().default(0),
    mergeable: text().notNull().default(''),
    task_id: text().references(() => tasks.id, { onDelete: 'set null' }),
    origin: text().notNull().default('outside'),
    host_created: integer().notNull().default(0),
    host_updated: integer().notNull().default(0),
    synced: integer().notNull().default(0),
}, (table) => [
  uniqueIndex('pull_requests_number').on(table.site, table.repo, table.number),
  index('pull_requests_task').on(table.task_id),
]);

export const pullSync = sqliteTable('pull_sync', {
    site: text().notNull(),
    repo: text().notNull(),
    connection: text().notNull().default(''),
    etag: text().notNull().default(''),
    last_modified: text().notNull().default(''),
    cursor: integer(),
    next_at: integer().notNull().default(0),
    polled: integer(),
    problem: text().notNull().default(''),
    rate_reset: integer(),
}, (table) => [primaryKey({ columns: [table.site, table.repo] })]);

export const pullSeen = sqliteTable('pull_seen', {
    person_id: text().notNull(),
    pull_id: text().notNull().references(() => pullRequests.id, { onDelete: 'cascade' }),
    comments_seen: integer().notNull().default(0),
    checks_seen: text().notNull().default(''),
    seen_at: integer().notNull(),
}, (table) => [primaryKey({ columns: [table.person_id, table.pull_id] })]);

export type PullRequestRow = typeof pullRequests.$inferSelect;
export type PullSyncRow = typeof pullSync.$inferSelect;
export type PullSeenRow = typeof pullSeen.$inferSelect;
