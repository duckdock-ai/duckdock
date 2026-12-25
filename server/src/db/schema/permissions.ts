import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';

export const ASK_CHOICES = ['once', 'task', 'session', 'project', 'always', 'refuse', 'stop'] as const;
export type AskChoice = (typeof ASK_CHOICES)[number];
export const ASK_STATUSES = ['open', 'answered', 'withdrawn', 'unasked'] as const;
export type AskStatus = (typeof ASK_STATUSES)[number];
export const ASKERS = ['task', 'here', 'lead'] as const;
export type Asker = (typeof ASKERS)[number];

export const RULE_EFFECTS = ['allow', 'ask', 'deny'] as const;
export type RuleEffect = (typeof RULE_EFFECTS)[number];
export const RULE_SCOPES = ['workspace', 'person', 'project', 'step', 'agent', 'task', 'session'] as const;
export type RuleScope = (typeof RULE_SCOPES)[number];
export const RULE_PLACES = ['any', 'inside', 'outside'] as const;
export type RulePlace = (typeof RULE_PLACES)[number];
export const RULE_ORIGINS = ['set', 'answer', 'template'] as const;
export type RuleOrigin = (typeof RULE_ORIGINS)[number];

export const asks = sqliteTable('asks', {
    id: text().primaryKey(),
    kind: text().notNull(),
    asker: text().$type<Asker>().notNull(),
    subject: text().notNull(),
    tool: text().notNull().default(''),
    input: text().notNull().default('{}'),
    patterns: text().notNull().default('[]'),
    options: text().notNull().default('[]'),
    risk: text().notNull().default(''),
    why: text().notNull().default(''),
    place: text().notNull().default(''),
    project_id: projectId(),
    task_id: text(),
    run_id: text(),
    session_id: text(),
    conversation_id: text(),
    agent: text().notNull().default(''),
    person: text(),
    status: text().$type<AskStatus>().notNull().default('open'),
    choice: text().$type<AskChoice>(),
    note: text().notNull().default(''),
    answered_by: text().notNull().default(''),
    answered_at: integer(),
    rule_id: text(),
    cause_rule_id: text(),
    asked_at: integer().notNull(),
}, (table) => [
  index('asks_status').on(table.status, table.asked_at),
  index('asks_task').on(table.task_id),
  index('asks_session').on(table.session_id),
]);

export const permissionRules = sqliteTable('permission_rules', {
    id: text().primaryKey(),
    kind: text().notNull(),
    pattern: text().notNull(),
    match: text().notNull().default(''),
    effect: text().$type<RuleEffect>().notNull(),
    place: text().$type<RulePlace>().notNull().default('any'),
    scope: text().$type<RuleScope>().notNull(),
    scope_id: text().notNull().default(''),
    origin: text().$type<RuleOrigin>().notNull(),
    template: text().notNull().default(''),
    category: text().notNull().default(''),
    risk: text().notNull().default(''),
    remember: integer().notNull().default(1),
    once: integer().notNull().default(0),
    note: text().notNull().default(''),
    by: text().notNull().default(''),
    ask_id: text(),
    at: integer().notNull(),
    last_used: integer(),
    revoked_at: integer(),
    revoked_by: text().notNull().default(''),
}, (table) => [
  index('permission_rules_scope_kind').on(table.scope, table.scope_id, table.kind),
]);

export type Ask = typeof asks.$inferSelect;
export type PermissionRule = typeof permissionRules.$inferSelect;
