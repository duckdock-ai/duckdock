import { type AnySQLiteColumn, index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { places } from './places.js';
import { spentTokens } from './columns.js';
import { projectId } from './projects.js';

import { TASK_STATES, type TaskState } from '../../shapes/taskStates.shared.js';

export const STATUSES = TASK_STATES;
export type Status = TaskState;
export const PROCESS_STATES = ['running', 'stopping', 'ended'] as const;
export type ProcessState = (typeof PROCESS_STATES)[number];
export const END_REASONS = ['exit', 'signal', 'stopped', 'task-over', 'timeout', 'quiet', 'lost'] as const;
export type EndReason = (typeof END_REASONS)[number];
export const RUN_KIND = { work: 'work', review: 'review', learning: 'learning', improvement: 'improvement', lead: 'lead', memory: 'memory', doubt: 'doubt', aside: 'aside', digest: 'digest', here: 'here', commit: 'commit', check: 'check', writing: 'writing', terms: 'terms', pictures: 'pictures', mapping: 'mapping', requests: 'requests' } as const;
export type RunKind = typeof RUN_KIND[keyof typeof RUN_KIND];
export const BACKGROUND_KINDS: readonly RunKind[] = [RUN_KIND.memory, RUN_KIND.digest, RUN_KIND.commit, RUN_KIND.improvement, RUN_KIND.check, RUN_KIND.writing, RUN_KIND.terms, RUN_KIND.pictures, RUN_KIND.mapping, RUN_KIND.requests];
export const BACKGROUND_LINE = 'background';
export const TASK_KINDS = ['task', 'epic'] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

export const AUTONOMIES = ['supervised', 'autonomous'] as const;
export type Autonomy = (typeof AUTONOMIES)[number] | '';

export const tasks = sqliteTable('tasks', {
    id: text().primaryKey(),
    project_id: projectId(),
    title: text().notNull(),
    description: text().notNull().default(''),
    status: text().$type<Status>().notNull().default('backlog'),
    agent_id: text(),
    branch: text(),
    worktree: text(),
    session_id: text(),
    pending_input: text().notNull().default(''),
    activity: text().notNull().default(''),
    problem_id: text(),
    hold_reason: text(),
    hold_repeats: integer().notNull().default(0),
    turns: integer().notNull().default(0),
    run_started: integer(),
    heartbeat: integer(),
    run_token: text().notNull().default(''),
    created: integer().notNull(),
    updated: integer().notNull(),
    pipeline_id: text(),
    stage_id: text(),
    loops: integer().notNull().default(0),
    sessions: text().notNull().default('{}'),
    ...spentTokens,
    skills: text().notNull().default('[]'),
    pages: text().notNull().default('[]'),
    kind: text().$type<TaskKind>().notNull().default('task'),
    parent_id: text().references((): AnySQLiteColumn => tasks.id, { onDelete: 'set null' }),
    criteria: text().notNull().default('[]'),
    brief: text().notNull().default('{}'),
    report: text().notNull().default('{}'),
    run_id: text(),
    needs: text().notNull().default('[]'),
    props: text().notNull().default('{}'),
    archived: integer(),
    catch_up: text().notNull().default(''),
    catch_up_at: integer(),
    author: text().notNull().default(''),
    wake: integer(),
    release_id: text().references((): AnySQLiteColumn => tasks.id, { onDelete: 'set null' }),
    named_status: text().notNull().default(''),
    epic_state: text().$type<Status>(),
    delivered: text().notNull().default(''),
    inputs: text().notNull().default('{}'),
    called_by: text(),
    conversation_id: text(),
    follow_up: text().notNull().default(''),
    autonomy: text().$type<Autonomy>().notNull().default(''),
    autonomy_by: text().notNull().default(''),
    origin: text().notNull().default(''),
    lane: text().notNull().default(''),
    place_id: text().references((): AnySQLiteColumn => places.id, { onDelete: 'set null' }),
    placed_on: text(),
    start_commit: text().notNull().default(''),
    touched: text().notNull().default('{}'),
    waits_on: text().notNull().default(''),
});

export const taskExt = sqliteTable('task_ext', {
    task_id: text().notNull().references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    plugin_id: text().notNull(),
    key: text().notNull(),
    value: text().notNull(),
    v: integer().notNull(),
    updated: integer().notNull(),
}, (table) => [
  primaryKey({ columns: [table.task_id, table.plugin_id, table.key] }),
  index('task_ext_plugin').on(table.plugin_id, table.key),
]);

export const runs = sqliteTable('runs', {
    id: text().primaryKey(),
    task_id: text().notNull(),
    agent_name: text().notNull(),
    runtime: text().notNull(),
    status: text().notNull(),
    started: integer().notNull(),
    ended: integer(),
    tokens_in: integer().notNull().default(0),
    tokens_out: integer().notNull().default(0),
    connection_id: text(),
    reviewable: integer().notNull().default(0),
    kind: text().$type<RunKind>().notNull().default('work'),
    project_id: text().notNull().default(''),
    person_id: text().notNull().default(''),
    cache_read: integer().notNull().default(0),
    cache_write: integer().notNull().default(0),
    cache_write_hour: integer().notNull().default(0),
    context: text().notNull().default(''),
    model: text().notNull().default(''),
    weighted: integer().notNull().default(0),
    details: text().notNull().default('{}'),
    prompt_hash: text().notNull().default(''),
    failure: text(),
    error: text(),
    fingerprint: text(),
}, (table) => [
  index('runs_project').on(table.project_id, table.started),
  index('runs_fingerprint').on(table.fingerprint, table.ended),
]);

export const prompts = sqliteTable('prompts', {
    hash: text().primaryKey(),
    text: text().notNull(),
    created: integer().notNull(),
});

export const events = sqliteTable('events', {
    id: integer().primaryKey({ autoIncrement: true }),
    task_id: text().notNull().references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    run_id: text(),
    ts: integer().notNull(),
    kind: text().notNull(),
    actor: text().notNull(),
    text: text().notNull(),
    detail: text().notNull().default(''),
}, (table) => [
  index('events_task').on(table.task_id, table.id),
]);

export const taskPlans = sqliteTable('task_plans', {
    task_id: text().primaryKey().references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    items: text().notNull(),
    updated: integer().notNull(),
});

export const processes = sqliteTable('processes', {
    id: text().primaryKey(),
    project_id: text().notNull(),
    task_id: text(),
    name: text().notNull(),
    command: text().notNull(),
    cwd: text().notNull(),
    port: integer(),
    pid: integer(),
    pgid: integer(),
    state: text().$type<ProcessState>().notNull(),
    exit_code: integer(),
    started: integer().notNull(),
    ended: integer(),
    birth: text(),
    reason: text().$type<EndReason>(),
    exit_signal: text(),
    timeout_ms: integer(),
    quiet_ms: integer(),
}, (table) => [
  index('processes_task').on(table.task_id, table.state),
]);

export type Task = typeof tasks.$inferSelect;
export type TaskEvent = typeof events.$inferSelect;

export type TaskProcess = typeof processes.$inferSelect;
export type TaskExtRow = typeof taskExt.$inferSelect;
