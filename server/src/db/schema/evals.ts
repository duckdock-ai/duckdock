import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { spentTokens } from './columns.js';
import { projectId } from './projects.js';
import { tasks } from './tasks.js';

export const EVAL_CASE_STATES = ['checking', 'ready', 'draft', 'flaky'] as const;
export type EvalCaseState = (typeof EVAL_CASE_STATES)[number];

export const evalCases = sqliteTable('eval_cases', {
    id: text().primaryKey(),
    project_id: projectId(),
    task_id: text().references(() => tasks.id, { onDelete: 'set null' }),
    title: text().notNull(),
    request: text().notNull(),
    start_commit: text().notNull(),
    started_at: integer().notNull(),
    reference: text().notNull().default(''),
    checks: text().notNull().default('[]'),
    rubric: text().notNull().default('[]'),
    pipeline_id: text(),
    agent_id: text(),
    ...spentTokens,
    state: text().$type<EvalCaseState>().notNull().default('checking'),
    check_note: text().notNull().default(''),
    created: integer().notNull(),
    updated: integer().notNull(),
}, (table) => [
  index('eval_cases_project').on(table.project_id, table.created),
]);

export type EvalCase = typeof evalCases.$inferSelect;

export const EVAL_RUN_STATES = ['running', 'done', 'stopped', 'failed'] as const;
export type EvalRunState = (typeof EVAL_RUN_STATES)[number];

export const evalRuns = sqliteTable('eval_runs', {
    id: text().primaryKey(),
    project_id: projectId(),
    improvement_id: text(),
    arms: text().notNull().default('[]'),
    case_ids: text().notNull().default('[]'),
    connection_id: text(),
    model: text().notNull().default(''),
    estimate: integer().notNull().default(0),
    budget: integer().notNull().default(0),
    spent: integer().notNull().default(0),
    budget_hit: integer().notNull().default(0),
    state: text().$type<EvalRunState>().notNull().default('running'),
    note: text().notNull().default(''),
    started_by: text().notNull().default(''),
    started: integer().notNull(),
    ended: integer(),
}, (table) => [
  index('eval_runs_project').on(table.project_id, table.started),
]);

export type EvalRun = typeof evalRuns.$inferSelect;

export const evalTrials = sqliteTable('eval_trials', {
    run_id: text().notNull().references(() => evalRuns.id, { onDelete: 'cascade' }),
    case_id: text().notNull(),
    arm: text().notNull(),
    rep: integer().notNull(),
    score: real().notNull(),
    outcome: text().notNull(),
    weighted: integer().notNull().default(0),
    wall_s: real().notNull().default(0),
    error: text().notNull().default(''),
    notes: text().notNull().default('[]'),
    record: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.run_id, table.case_id, table.arm, table.rep] }),
]);

export type EvalTrial = typeof evalTrials.$inferSelect;
