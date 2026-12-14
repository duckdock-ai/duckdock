import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';

export const DECISION_KINDS = ['accepted', 'overridden', 'returned', 'undone', 'auto_accepted'] as const;
export type DecisionKind = (typeof DECISION_KINDS)[number];
export const DECIDER_KINDS = ['person', 'lead', 'rule'] as const;
export type DeciderKind = (typeof DECIDER_KINDS)[number];

export const decisions = sqliteTable('decisions', {
    id: text().primaryKey(),
    project_id: projectId(),
    task_id: text().notNull(),
    task_title: text().notNull(),
    kind: text().$type<DecisionKind>().notNull(),
    decider_kind: text().$type<DeciderKind>().notNull(),
    decider: text().notNull(),
    rule_id: text(),
    why: text().notNull().default(''),
    evidence: text().notNull().default('[]'),
    gate: text().notNull().default('{}'),
    page_id: text(),
    would: text().notNull().default('[]'),
    ts: integer().notNull(),
}, (table) => [
  index('decisions_project').on(table.project_id, table.ts),
  index('decisions_task').on(table.task_id, table.ts),
]);

export type Decision = typeof decisions.$inferSelect;
