import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';
import { tasks } from './tasks.js';

export const DECISION_KINDS = ['accepted', 'overridden', 'returned', 'undone', 'auto_accepted', 'dropped'] as const;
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

export const pending_accepts = sqliteTable('pending_accepts', {
    task_id: text().primaryKey().references(() => tasks.id, { onDelete: 'cascade' }),
    input: text().notNull(),
    actor: text().notNull(),
    due: integer().notNull(),
    ts: integer().notNull(),
}, (table) => [index('pending_accepts_due').on(table.due)]);

export type PendingAccept = typeof pending_accepts.$inferSelect;
