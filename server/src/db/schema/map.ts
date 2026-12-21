import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { projectId } from './projects.js';
import type { Confidence, MapNodeKind, MapStatus, PassClass, Tier } from '../../map/mapShapes.shared.js';
import type { EdgeType } from '../../map/mapTypes.shared.js';
import type { Change, UnitKind } from '../../models/codeGraph.shared.js';

export const mapState = sqliteTable('map_state', {
    project_id: projectId().primaryKey(),
    head: text().notNull().default(''),
    first_head: text().notNull().default(''),
    built_at: integer().notNull().default(0),
    status: text().$type<MapStatus>().notNull().default('empty'),
    pass: text().$type<PassClass | ''>().notNull().default(''),
    reason: text().notNull().default(''),
    stage: text().notNull().default(''),
    done: integer().notNull().default(0),
    of: integer().notNull().default(0),
    took_ms: integer().notNull().default(0),
    last_error: text().notNull().default(''),
    files: integer().notNull().default(0),
    unread: text().notNull().default('[]'),
    missing: text().notNull().default('[]'),
    schema_version: integer().notNull().default(0),
    grammar: text().notNull().default(''),
});

export const mapFiles = sqliteTable('map_file', {
    project_id: projectId(),
    path: text().notNull(),
    blob: text().notNull(),
    print: text().notNull().default(''),
    lang: text().notNull().default(''),
    tier: text().$type<Tier>().notNull(),
    area: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.project_id, table.path] }),
]);

export const mapNodes = sqliteTable('map_node', {
    project_id: projectId(),
    id: text().notNull(),
    kind: text().$type<MapNodeKind>().notNull(),
    sub: text().$type<UnitKind | ''>().notNull().default(''),
    name: text().notNull(),
    file: text().notNull(),
    line: integer().notNull(),
    end: integer().notNull(),
    head: text().notNull(),
    entry: integer({ mode: 'boolean' }).notNull().default(false),
    area: text().notNull(),
    starts: text().notNull().default(''),
    hash: text().notNull().default(''),
    words: text().notNull().default(''),
}, (table) => [
  primaryKey({ columns: [table.project_id, table.id] }),
  index('map_node_file').on(table.project_id, table.file),
]);

export const mapEdges = sqliteTable('map_edge', {
    project_id: projectId(),
    from_id: text().notNull(),
    to_id: text().notNull(),
    kind: text().$type<EdgeType>().notNull(),
    conf: text().$type<Confidence>().notNull(),
    count: integer().notNull().default(1),
    file: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.project_id, table.from_id, table.to_id, table.kind] }),
  index('map_edge_to').on(table.project_id, table.to_id),
  index('map_edge_file').on(table.project_id, table.file),
]);

export const mapChanges = sqliteTable('map_change', {
    id: integer().primaryKey({ autoIncrement: true }),
    project_id: projectId(),
    head: text().notNull(),
    file: text().notNull(),
    node_id: text().notNull(),
    change: text().$type<Exclude<Change, 'same'>>().notNull(),
    area: text().notNull(),
    at: integer().notNull(),
}, (table) => [
  index('map_change_head').on(table.project_id, table.head),
]);

export type MapStateRow = typeof mapState.$inferSelect;
export type MapFileRow = typeof mapFiles.$inferSelect;
export type MapNodeRow = typeof mapNodes.$inferSelect;
export type MapEdgeRow = typeof mapEdges.$inferSelect;
export type MapChangeRow = typeof mapChanges.$inferInsert;

export const mapSeen = sqliteTable('map_seen', {
    project_id: projectId(),
    person: text().notNull(),
    head: text().notNull(),
    at: integer().notNull(),
}, (table) => [
  primaryKey({ columns: [table.project_id, table.person] }),
]);

export const mapTouch = sqliteTable('map_touch', {
    project_id: projectId(),
    task_id: text().notNull(),
    node_id: text().notNull(),
}, (table) => [
  primaryKey({ columns: [table.task_id, table.node_id] }),
  index('map_touch_project').on(table.project_id),
]);

export const mapLessons = sqliteTable('map_lesson', {
    project_id: projectId(),
    file: text().notNull(),
    blob: text().notNull(),
    overview: text().notNull(),
    sections: text().notNull().default('[]'),
    model: text().notNull().default(''),
    written_at: integer().notNull(),
}, (table) => [
  primaryKey({ columns: [table.project_id, table.file] }),
]);
export type MapLessonRow = typeof mapLessons.$inferSelect;
