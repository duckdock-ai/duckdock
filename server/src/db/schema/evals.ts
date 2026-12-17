import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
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
