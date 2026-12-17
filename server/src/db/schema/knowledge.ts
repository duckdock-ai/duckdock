import { type AnySQLiteColumn, blob, index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { tasks } from './tasks.js';
import { projectId } from './projects.js';
import type { MemoryOrigin } from '../../knowledge/pageSource.shared.js';
import type { PictureRead } from '../../knowledge/documentShapes.shared.js';

export const MEMORY_KINDS = ['plan', 'decision', 'note', 'area', 'diagram', 'gotcha', 'standard'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export type MemoryStatus = 'active' | 'obsolete';
export type { MemoryOrigin };
export type ProposalStatus = 'open' | 'accepted' | 'rejected';

export const skillUsage = sqliteTable('skill_usage', {
    skill: text().primaryKey(),
    loaded: integer().notNull(),
    last_loaded: integer(),
    changed: integer().notNull(),
    last_changed: integer(),
});

export const skillChanges = sqliteTable('skill_changes', {
    id: integer().primaryKey({ autoIncrement: true }),
    skill: text().notNull(),
    op: text().notNull(),
    actor: text().notNull(),
    task_id: text(),
    project_id: text(),
    why: text().notNull(),
    before: text(),
    after: text().notNull(),
    created: integer().notNull(),
    undone: integer(),
    file: text().notNull().default('SKILL.md'),
});

export const statecharts = sqliteTable('statecharts', {
    id: text().primaryKey(),
    project_id: text().notNull(),
    task_id: text(),
    path: text().notNull(),
    title: text().notNull(),
    passed: integer().notNull(),
    checked: integer().notNull(),
    chart: text().notNull(),
    output: text().notNull(),
});

export const memory = sqliteTable('memory', {
    id: text().primaryKey(),
    project_id: projectId(),
    kind: text().$type<MemoryKind>().notNull(),
    title: text().notNull(),
    body: text().notNull().default(''),
    author: text().notNull().default(''),
    task_id: text(),
    created: integer().notNull(),
    updated: integer().notNull(),
    version: integer().notNull().default(1),
    status: text().$type<MemoryStatus>().notNull().default('active'),
    parent_id: text(),
    position: real().notNull().default(0),
    pinned: integer().notNull().default(0),
    icon: text().notNull().default(''),
    properties: text().notNull().default(''),
    props: text().notNull().default('{}'),
    layout: text().notNull().default('{}'),
    origin: text().$type<MemoryOrigin>().notNull().default('person'),
    confirmed: integer().notNull().default(1),
}, (table) => [
  index('memory_project').on(table.project_id, table.updated),
]);

export const memoryVersions = sqliteTable('memory_versions', {
    memory_id: text().notNull().references((): AnySQLiteColumn => memory.id, { onDelete: 'cascade' }),
    version: integer().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    author: text().notNull().default(''),
    task_id: text(),
    ts: integer().notNull(),
    origin: text().$type<MemoryOrigin | ''>().notNull().default(''),
    conversation_id: text(),
    message_id: integer(),
    confirmed: integer().notNull().default(0),
}, (table) => [
  primaryKey({ columns: [table.memory_id, table.version] }),
  index('memory_versions_conversation').on(table.conversation_id, table.ts),
]);

export const memoryProposals = sqliteTable('memory_proposals', {
    id: text().primaryKey(),
    project_id: text().notNull(),
    task_id: text().notNull().references((): AnySQLiteColumn => tasks.id, { onDelete: 'cascade' }),
    memory_id: text(),
    parent_id: text(),
    base_version: integer(),
    kind: text().$type<MemoryKind>().notNull(),
    title: text().notNull(),
    body: text().notNull(),
    reason: text().notNull().default(''),
    author: text().notNull(),
    status: text().$type<ProposalStatus>().notNull().default('open'),
    decided_by: text(),
    decided: integer(),
    created: integer().notNull(),
}, (table) => [
  index('memory_proposals_task').on(table.task_id, table.status),
]);

export const KNOWLEDGE_SOURCES = ['pages', 'documents', 'tasks', 'conversations'] as const;
export type KnowledgeSourceId = (typeof KNOWLEDGE_SOURCES)[number];

export const knowledgeChunks = sqliteTable('knowledge_chunks', {
    id: integer().primaryKey({ autoIncrement: true }),
    project_id: projectId(),
    source: text().$type<KnowledgeSourceId>().notNull(),
    ref: text().notNull(),
    section: text().notNull().default(''),
    part: integer().notNull().default(0),
    title: text().notNull().default(''),
    heading: text().notNull().default(''),
    text: text().notNull().default(''),
    pages: text().notNull().default(''),
    changed: integer().notNull().default(0),
    flag: text().notNull().default(''),
    hash: text().notNull(),
    model: text().notNull().default(''),
    embedding: blob({ mode: 'buffer' }),
    terms: text().notNull().default(''),
    terms_by: text().notNull().default(''),
}, (table) => [
  index('knowledge_chunks_ref').on(table.source, table.ref),
  index('knowledge_chunks_project').on(table.project_id),
]);

export const KNOWLEDGE_ITEM_STATES = ['indexed', 'skipped'] as const;
export type KnowledgeItemState = (typeof KNOWLEDGE_ITEM_STATES)[number];
export const knowledgeItems = sqliteTable('knowledge_items', {
    project_id: projectId(),
    source: text().$type<KnowledgeSourceId>().notNull(),
    ref: text().notNull(),
    version: text().notNull(),
    format: text().notNull().default(''),
    state: text().$type<KnowledgeItemState>().notNull().default('indexed'),
    reason: text().notNull().default(''),
    detail: text().notNull().default(''),
    pages: integer().notNull().default(0),
    chars: integer().notNull().default(0),
    report: text().notNull().default(''),
    indexed: integer().notNull(),
}, (table) => [
  primaryKey({ columns: [table.project_id, table.source, table.ref] }),
]);

export const pictureReadings = sqliteTable('picture_readings', {
    hash: text().notNull(),
    read: text().$type<PictureRead>().notNull(),
    model: text().notNull().default(''),
    text: text().notNull().default(''),
    at: integer().notNull(),
}, (table) => [
  primaryKey({ columns: [table.hash, table.read] }),
]);


export const embeddingCache = sqliteTable('embedding_cache', {
    embedder: text().notNull(),
    hash: text().notNull(),
    vector: blob({ mode: 'buffer' }).notNull(),
    used: integer().notNull(),
}, (table) => [
  primaryKey({ columns: [table.embedder, table.hash] }),
  index('embedding_cache_used').on(table.used),
]);

export type Proposal = typeof memoryProposals.$inferSelect;
export type SkillChange = typeof skillChanges.$inferSelect;
export type SkillUsage = typeof skillUsage.$inferSelect;
export type Chunk = typeof knowledgeChunks.$inferSelect;
export type KnowledgeItem = typeof knowledgeItems.$inferSelect;
export type PictureReading = typeof pictureReadings.$inferSelect;
export type MemoryEntry = typeof memory.$inferSelect;
export type MemoryVersion = typeof memoryVersions.$inferSelect;
