import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';

export const IMPROVEMENT_SOURCES = ['review', 'lead', 'person'] as const;
export type ImprovementSource = (typeof IMPROVEMENT_SOURCES)[number];
export const IMPROVEMENT_KINDS = ['pipeline', 'purpose', 'prompt', 'skill', 'tools', 'missing', 'rule'] as const;
export type ImprovementKind = (typeof IMPROVEMENT_KINDS)[number];
export const IMPROVEMENT_STATES = ['open', 'accepted', 'rejected', 'failed'] as const;
export type ImprovementState = (typeof IMPROVEMENT_STATES)[number];
export const EVAL_STATES = ['none', 'needed', 'better', 'same', 'worse'] as const;
export type EvalState = (typeof EVAL_STATES)[number];

export const improvements = sqliteTable('improvements', {
    id: text().primaryKey(),
    project_id: projectId(),
    source: text().$type<ImprovementSource>().notNull(),
    author: text().notNull(),
    kind: text().$type<ImprovementKind>().notNull(),
    title: text().notNull(),
    why: text().notNull().default(''),
    attempted: text().notNull().default(''),
    evidence: text().notNull().default('[]'),
    change: text().notNull().default('[]'),
    fingerprint: text().notNull(),
    status: text().$type<ImprovementState>().notNull().default('open'),
    eval: text().$type<EvalState>().notNull().default('none'),
    eval_note: text().notNull().default(''),
    reason: text().notNull().default(''),
    result: text().notNull().default(''),
    decided_by: text(),
    decided: integer(),
    run_id: text(),
    created: integer().notNull(),
}, (table) => [
  index('improvements_project').on(table.project_id, table.status),
  index('improvements_fingerprint').on(table.project_id, table.fingerprint),
]);

export type Improvement = typeof improvements.$inferSelect;
