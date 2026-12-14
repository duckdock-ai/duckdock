import { index, integer, sqliteTable, text, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { projects } from './projects.js';
import { tasks } from './tasks.js';

export const ruleSets = sqliteTable('rule_sets', {
    id: text().primaryKey(),
    shipped: text().notNull().default(''),
    name: text().notNull().default(''),
    about: text().notNull().default(''),
    created: integer().notNull(),
});

export const rules = sqliteTable('rules', {
    id: text().primaryKey(),
    project_id: text().references((): AnySQLiteColumn => projects.id, { onDelete: 'cascade' }),
    set_id: text().references((): AnySQLiteColumn => ruleSets.id, { onDelete: 'cascade' }),
    from_set: text().notNull().default(''),
    shipped: text().notNull().default(''),
    position: integer().notNull().default(0),
    name: text().notNull().default(''),
    event: text().notNull(),
    checks: text().notNull().default('[]'),
    combine: text().notNull().default('all'),
    command: text().notNull().default(''),
    input: text().notNull().default('{}'),
    decides: integer().notNull().default(0),
    off: integer().notNull().default(0),
    turned_on_by: text().notNull().default(''),
    created: integer().notNull(),
}, (table) => [
  index('rules_project').on(table.project_id, table.event),
  index('rules_set').on(table.set_id),
]);

export const decisionHolds = sqliteTable('decision_holds', {
    id: text().primaryKey(),
    task_id: text().notNull().references(() => tasks.id, { onDelete: 'cascade' }),
    stage_id: text().notNull(),
    rule_id: text(),
    by: text().notNull(),
    why: text().notNull().default(''),
    event: text().notNull().default('{}'),
    ts: integer().notNull(),
}, (table) => [
  index('decision_holds_task').on(table.task_id),
]);

export type RuleSet = typeof ruleSets.$inferSelect;
export type Rule = typeof rules.$inferSelect;
export type DecisionHold = typeof decisionHolds.$inferSelect;
