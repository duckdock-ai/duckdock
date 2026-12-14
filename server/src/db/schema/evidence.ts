import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { tasks } from './tasks.js';

export const EVIDENCE_STATUSES = ['passed', 'failed'] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];
export const EVIDENCE_APPLIES = ['always', 'criteria', 'check', 'review'] as const;
export type EvidenceApplies = (typeof EVIDENCE_APPLIES)[number];

export const evidenceKinds = sqliteTable('evidence_kinds', {
    id: text().primaryKey(),
    key: text().notNull(),
    name: text().notNull().default(''),
    shipped: text().notNull().default(''),
    applies: text().$type<EvidenceApplies>().notNull().default('always'),
    counts: text().notNull().default(''),
    position: integer().notNull().default(0),
    off: integer().notNull().default(0),
    created: integer().notNull(),
}, (table) => [
  uniqueIndex('evidence_kinds_key').on(table.key),
]);

export const evidence = sqliteTable('evidence', {
    id: text().primaryKey(),
    task_id: text().notNull().references(() => tasks.id, { onDelete: 'cascade' }),
    kind: text().notNull(),
    step: text().notNull().default(''),
    source: text().notNull(),
    head: text().notNull().default(''),
    tree: text().notNull().default(''),
    base: text().notNull().default(''),
    uncommitted: integer().notNull().default(0),
    status: text().$type<EvidenceStatus>().notNull(),
    data: text().notNull().default('{}'),
    ts: integer().notNull(),
    stale: integer().notNull().default(0),
}, (table) => [
  index('evidence_task').on(table.task_id, table.kind, table.ts),
]);

export type EvidenceKind = typeof evidenceKinds.$inferSelect;
export type Evidence = typeof evidence.$inferSelect;
