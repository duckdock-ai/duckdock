import { type AnySQLiteColumn, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { spentTokens } from './columns.js';
import { tasks } from './tasks.js';
import type { TrialEnd } from '../../shapes/trial.shared.js';

export const RUN_STATES = ['running', 'done', 'stopped'] as const;
export type RunState = (typeof RUN_STATES)[number];
export const STEP_STATES = ['running', 'done', 'held', 'failed', 'stopped'] as const;
export type StepState = (typeof STEP_STATES)[number];

export const pipelines = sqliteTable('pipelines', {
    id: text().primaryKey(),
    name: text().notNull(),
    stages: text().notNull().default('[]'),
    max_loops: integer().notNull().default(2),
    created: integer().notNull(),
    edges: text().notNull().default('[]'),
    layout: text().notNull().default('{}'),
    version: integer().notNull().default(1),
    published_id: text(),
    failure_flow_id: text(),
    purpose: text().notNull().default(''),
    inputs: text().notNull().default(''),
    pins: text().notNull().default('{}'),
});

export const flowRuns = sqliteTable('flow_runs', {
    id: text().primaryKey(),
    project_id: text().notNull(),
    task_id: text().references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    flow_id: text().notNull(),
    flow_name: text().notNull(),
    status: text().$type<RunState>().notNull(),
    source: text().notNull(),
    input: text().notNull().default('{}'),
    started: integer().notNull(),
    ended: integer(),
    version_id: text().notNull().default(''),
}, (table) => [
  index('flow_runs_task').on(table.task_id, table.started),
]);

export const flowSteps = sqliteTable('flow_steps', {
    id: text().primaryKey(),
    run_id: text().notNull().references((): AnySQLiteColumn => flowRuns.id, { onDelete: 'cascade' }),
    seq: integer().notNull(),
    node_id: text().notNull(),
    name: text().notNull(),
    kind: text().notNull(),
    performer: text().notNull(),
    status: text().$type<StepState>().notNull(),
    outcome: text(),
    input: text().notNull().default(''),
    output: text().notNull().default(''),
    note: text().notNull().default(''),
    started: integer().notNull(),
    ended: integer(),
    tries: integer().notNull().default(0),
    interrupted: integer().notNull().default(0),
    part_of: text(),
    ...spentTokens,
}, (table) => [
  index('flow_steps_run').on(table.run_id, table.seq),
]);

export const flowVersions = sqliteTable('flow_versions', {
    id: text().primaryKey(),
    flow_id: text().notNull(),
    n: integer().notNull(),
    graph: text().notNull(),
    name: text().notNull().default(''),
    note: text().notNull().default(''),
    author: text().notNull().default(''),
    created: integer().notNull(),
}, (table) => [
  index('flow_versions_flow').on(table.flow_id, table.n),
]);

export const flowTrials = sqliteTable('flow_trials', {
    id: text().primaryKey(),
    flow_id: text().notNull(),
    project_id: text().notNull(),
    task_id: text(),
    task_title: text().notNull().default(''),
    author: text().notNull().default(''),
    ended_by: text().$type<TrialEnd>().notNull(),
    why: text().notNull().default(''),
    graph: text().notNull(),
    steps: text().notNull().default('[]'),
    started: integer().notNull(),
    ended: integer().notNull(),
}, (table) => [
  index('flow_trials_flow').on(table.flow_id, table.started),
]);

export type FlowTrialRow = typeof flowTrials.$inferSelect;
export type FlowRun = typeof flowRuns.$inferSelect;
export type FlowStep = typeof flowSteps.$inferSelect;
export type NewFlowStep = typeof flowSteps.$inferInsert;
export type FlowVersion = typeof flowVersions.$inferSelect;
