import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { spentTokens } from './columns.js';
import { projectId } from './projects.js';

export const HERE_MODES = ['ask', 'edits', 'all'] as const;
export type HereMode = (typeof HERE_MODES)[number];
export const HERE_ROLES = ['user', 'agent', 'step', 'system', 'summary', 'review'] as const;
export type HereRole = (typeof HERE_ROLES)[number];

export const hereSessions = sqliteTable('here_sessions', {
    id: text().primaryKey(),
    project_id: projectId(),
    folder: text().notNull(),
    agent_id: text().notNull().default(''),
    runtime: text().notNull(),
    connection_id: text(),
    model: text().notNull().default(''),
    mode: text().$type<HereMode>().notNull().default('ask'),
    session_id: text(),
    title: text().notNull().default(''),
    created: integer().notNull(),
    updated: integer().notNull(),
    ...spentTokens,
}, (table) => [
  index('here_sessions_folder').on(table.folder, table.updated),
]);

export const hereLines = sqliteTable('here_lines', {
    id: integer().primaryKey({ autoIncrement: true }),
    session_id: text().notNull().references(() => hereSessions.id, { onDelete: 'cascade' }),
    ts: integer().notNull(),
    role: text().$type<HereRole>().notNull(),
    text: text().notNull(),
    detail: text().notNull().default(''),
}, (table) => [
  index('here_lines_session').on(table.session_id, table.id),
]);

export type HereSession = typeof hereSessions.$inferSelect;
export type HereLine = typeof hereLines.$inferSelect;
