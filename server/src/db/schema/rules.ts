import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';

export const RULE_EVENTS = ['waits_for_person'] as const;
export type RuleEvent = (typeof RULE_EVENTS)[number];

export const rules = sqliteTable('rules', {
    id: text().primaryKey(),
    project_id: projectId(),
    template: text().notNull().default(''),
    name: text().notNull(),
    event: text().$type<RuleEvent>().notNull(),
    checks: text().notNull().default('[]'),
    combine: text().notNull().default('all'),
    command: text().notNull().default(''),
    input: text().notNull().default('{}'),
    off: integer().notNull().default(0),
    turned_on_by: text().notNull().default(''),
    created: integer().notNull(),
}, (table) => [
  index('rules_project').on(table.project_id, table.event),
]);

export type Rule = typeof rules.$inferSelect;
