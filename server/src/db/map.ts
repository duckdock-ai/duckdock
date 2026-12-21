import { and, eq, inArray, sql } from 'drizzle-orm';
import './core.js';
import { orm } from './connection.js';
import { mapChanges, mapEdges, mapFiles, mapLessons, mapNodes, mapSeen, mapState, mapTouch, type MapChangeRow, type MapLessonRow, type MapEdgeRow, type MapFileRow, type MapNodeRow, type MapStateRow } from './schema/index.js';

export type { MapChangeRow, MapEdgeRow, MapFileRow, MapLessonRow, MapNodeRow, MapStateRow } from './schema/index.js';
export type MapChangeStored = typeof mapChanges.$inferSelect;

const ROWS_PER_INSERT = 400;
const KEPT_HEADS = 500;

export const mapStateOf = (projectId: string): MapStateRow | undefined => orm.select().from(mapState).where(eq(mapState.project_id, projectId)).get();

export function setMapState(projectId: string, fields: Partial<Omit<MapStateRow, 'project_id'>>): void {
  orm.insert(mapState).values({ project_id: projectId, ...fields }).onConflictDoUpdate({ target: mapState.project_id, set: fields }).run();
}

export const mapFilesOf = (projectId: string): MapFileRow[] => orm.select().from(mapFiles).where(eq(mapFiles.project_id, projectId)).all();
export const mapNodesOf = (projectId: string): MapNodeRow[] => orm.select().from(mapNodes).where(eq(mapNodes.project_id, projectId)).all();
export const mapEdgesOf = (projectId: string): MapEdgeRow[] => orm.select().from(mapEdges).where(eq(mapEdges.project_id, projectId)).all();

function inParts<T>(rows: T[], each: (part: T[]) => void): void {
  for (let at = 0; at < rows.length; at += ROWS_PER_INSERT) each(rows.slice(at, at + ROWS_PER_INSERT));
}

export function nodesIn(projectId: string, files: string[]): MapNodeRow[] {
  const found: MapNodeRow[] = [];
  inParts(files, (part) => { found.push(...orm.select().from(mapNodes).where(and(eq(mapNodes.project_id, projectId), inArray(mapNodes.file, part))).all()); });
  return found;
}

export function filesUsing(projectId: string, files: string[]): string[] {
  const found = new Set<string>();
  inParts(files, (part) => {
    const rows = orm.selectDistinct({ file: mapEdges.file }).from(mapEdges).innerJoin(mapNodes, and(eq(mapNodes.project_id, mapEdges.project_id), eq(mapNodes.id, mapEdges.to_id))).where(and(eq(mapEdges.project_id, projectId), inArray(mapNodes.file, part))).all();
    for (const row of rows) found.add(row.file);
  });
  return [...found];
}

export interface MapWrite {
  files: MapFileRow[];
  dropped: string[];
  reread: string[];
  nodes: MapNodeRow[];
  edges: MapEdgeRow[];
  changes: MapChangeRow[];
  state: Partial<Omit<MapStateRow, 'project_id'>>;
}

function pruneChanges(projectId: string): void {
  orm.run(sql`DELETE FROM map_change WHERE project_id = ${projectId} AND head NOT IN (SELECT head FROM map_change WHERE project_id = ${projectId} GROUP BY head ORDER BY MAX(at) DESC LIMIT ${KEPT_HEADS})`);
}

export function writeMap(projectId: string, write: MapWrite): void {
  orm.transaction((tx) => {
    const gone = [...write.dropped, ...write.reread];
    inParts(gone, (part) => {
      tx.delete(mapNodes).where(and(eq(mapNodes.project_id, projectId), inArray(mapNodes.file, part))).run();
      tx.delete(mapEdges).where(and(eq(mapEdges.project_id, projectId), inArray(mapEdges.file, part))).run();
    });
    inParts(write.dropped, (part) => { tx.delete(mapFiles).where(and(eq(mapFiles.project_id, projectId), inArray(mapFiles.path, part))).run(); });
    inParts(write.files, (part) => {
      tx.insert(mapFiles).values(part).onConflictDoUpdate({ target: [mapFiles.project_id, mapFiles.path], set: { blob: sql`excluded.blob`, print: sql`excluded.print`, lang: sql`excluded.lang`, tier: sql`excluded.tier`, area: sql`excluded.area` } }).run();
    });
    inParts(write.nodes, (part) => { tx.insert(mapNodes).values(part).onConflictDoNothing().run(); });
    inParts(write.edges, (part) => { tx.insert(mapEdges).values(part).onConflictDoNothing().run(); });
    tx.run(sql`DELETE FROM map_edge WHERE project_id = ${projectId} AND (to_id NOT IN (SELECT id FROM map_node WHERE project_id = ${projectId}) OR from_id NOT IN (SELECT id FROM map_node WHERE project_id = ${projectId}))`);
    inParts(write.changes, (part) => { tx.insert(mapChanges).values(part).run(); });
    tx.insert(mapState).values({ project_id: projectId, ...write.state }).onConflictDoUpdate({ target: mapState.project_id, set: write.state }).run();
  });
  pruneChanges(projectId);
}

export const seenHeadOf = (projectId: string, person: string): string | undefined => orm.select({ head: mapSeen.head }).from(mapSeen).where(and(eq(mapSeen.project_id, projectId), eq(mapSeen.person, person))).get()?.head;

export function markMapSeen(projectId: string, person: string, head: string): void {
  orm.insert(mapSeen).values({ project_id: projectId, person, head, at: Date.now() }).onConflictDoUpdate({ target: [mapSeen.project_id, mapSeen.person], set: { head, at: Date.now() } }).run();
}

export function changesAt(projectId: string, heads: string[]): MapChangeStored[] {
  const found: MapChangeStored[] = [];
  inParts(heads, (part) => { found.push(...orm.select().from(mapChanges).where(and(eq(mapChanges.project_id, projectId), inArray(mapChanges.head, part))).all()); });
  return found;
}

export const touchedNodes = (taskId: string): string[] => orm.select({ id: mapTouch.node_id }).from(mapTouch).where(eq(mapTouch.task_id, taskId)).all().map((row) => row.id);

export function keepTouchedNodes(projectId: string, taskId: string, nodes: string[]): void {
  orm.transaction((tx) => {
    tx.delete(mapTouch).where(eq(mapTouch.task_id, taskId)).run();
    inParts([...new Set(nodes)], (part) => { tx.insert(mapTouch).values(part.map((node_id) => ({ project_id: projectId, task_id: taskId, node_id }))).run(); });
  });
}

export const mapFilesAt = (projectId: string, paths: string[]): MapFileRow[] => {
  const found: MapFileRow[] = [];
  inParts(paths, (part) => { found.push(...orm.select().from(mapFiles).where(and(eq(mapFiles.project_id, projectId), inArray(mapFiles.path, part))).all()); });
  return found;
};

export function callsBetween(projectId: string, from: string[], to: string[]): MapEdgeRow[] {
  if (!from.length || !to.length) return [];
  const targets = new Set(to);
  const found: MapEdgeRow[] = [];
  inParts(from, (part) => { found.push(...orm.select().from(mapEdges).where(and(eq(mapEdges.project_id, projectId), eq(mapEdges.kind, 'calls'), inArray(mapEdges.from_id, part))).all().filter((edge) => targets.has(edge.to_id))); });
  return found;
}

export const mapLessonOf = (projectId: string, file: string): MapLessonRow | undefined => orm.select().from(mapLessons).where(and(eq(mapLessons.project_id, projectId), eq(mapLessons.file, file))).get();
export const mapLessonFiles = (projectId: string): Set<string> => new Set(orm.select({ file: mapLessons.file }).from(mapLessons).where(eq(mapLessons.project_id, projectId)).all().map((row) => row.file));
export function saveMapLesson(row: MapLessonRow): void {
  orm.insert(mapLessons).values(row).onConflictDoUpdate({ target: [mapLessons.project_id, mapLessons.file], set: { blob: row.blob, overview: row.overview, sections: row.sections, model: row.model, written_at: row.written_at } }).run();
}
