import { type AnySQLiteColumn, integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { places } from './places.js';
import { FIRST_COPY_DAYS } from '../../shapes/copies.shared.js';

export type EnvironmentState = 'unknown' | 'up' | 'down' | 'updating' | 'failed';

export const ARCHIVE_DAYS = 14;

export const projects = sqliteTable('projects', {
    id: text().primaryKey(),
    name: text().notNull(),
    repo_path: text().notNull(),
    base_branch: text().notNull(),
    slots: integer().notNull().default(2),
    created: integer().notNull(),
    pipeline_id: text(),
    links: text().notNull().default('[]'),
    properties: text().notNull().default(''),
    statuses: text().notNull().default(''),
    notify: text().notNull().default(''),
    archive_days: integer().notNull().default(ARCHIVE_DAYS),
    copy_days: integer().notNull().default(FIRST_COPY_DAYS),
    check_command: text().notNull().default(''),
    prepare_command: text().notNull().default(''),
    icon: text().notNull().default(''),
    isolation: text().notNull().default('on'),
    place_id: text().references((): AnySQLiteColumn => places.id, { onDelete: 'set null' }),
    permission_template: text().notNull().default(''),
    hosts: text().notNull().default('[]'),
    carried: text().notNull().default('[]'),
    analysis_task: text(),
    commands: text().notNull().default('[]'),
    gate: text().notNull().default('{}'),
    risk_paths: text().notNull().default('[]'),
    release: text().notNull().default(''),
    agents_start: text().notNull().default('off'),
    queue_overlaps: text().notNull().default('apart'),
    repo_settings: text().notNull().default('off'),
    task_budget_tokens: integer().notNull().default(0),
    daily_budget_tokens: integer().notNull().default(0),
    weekly_budget_tokens: integer().notNull().default(0),
    knowledge_globs: text().notNull().default('[]'),
    process_source: text().notNull().default(''),
    process_pipelines: text().notNull().default('[]'),
});

export const projectId = () => text().notNull().references((): AnySQLiteColumn => projects.id, { onDelete: 'cascade' });

export const environments = sqliteTable('environments', {
    id: text().primaryKey(),
    project_id: projectId(),
    name: text().notNull(),
    dir: text().notNull().default(''),
    refresh_command: text().notNull(),
    status_command: text().notNull().default(''),
    stop_command: text().notNull().default(''),
    url: text().notNull().default(''),
    serves: text().notNull().default('[]'),
    state: text().$type<EnvironmentState>().notNull().default('unknown'),
    revisions: text().notNull().default('{}'),
    detail: text().notNull().default(''),
    checked: integer(),
    updated: integer(),
    created: integer().notNull(),
});

export const views = sqliteTable('views', {
    id: text().primaryKey(),
    project_id: projectId(),
    collection: text().notNull(),
    name: text().notNull(),
    settings: text().notNull().default('{}'),
    position: real().notNull().default(0),
    created: integer().notNull(),
    updated: integer().notNull(),
});

export const triggers = sqliteTable('triggers', {
    id: text().primaryKey(),
    project_id: projectId(),
    name: text().notNull(),
    cron: text().notNull(),
    title: text().notNull(),
    description: text().notNull().default(''),
    pipeline_id: text(),
    agent_id: text(),
    enabled: integer().notNull().default(1),
    since: integer().notNull(),
    last_fired: integer(),
    last_task: text(),
    created: integer().notNull(),
    connection: text().notNull().default(''),
    event: text().notNull().default(''),
    inputs: text().notNull().default('{}'),
    seen: text(),
    last_polled: integer(),
    problem: text().notNull().default(''),
});

export type Project = typeof projects.$inferSelect;
export type ViewRow = typeof views.$inferSelect;
export type Environment = typeof environments.$inferSelect;
export type Trigger = typeof triggers.$inferSelect;
