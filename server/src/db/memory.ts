import { and, desc, eq, gte, lt, ne, or, sql } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { memory, memoryVersions, type MemoryEntry, type MemoryKind, type MemoryOrigin, type MemoryStatus, type MemoryVersion } from './schema/index.js';

export { MEMORY_KINDS, type MemoryEntry, type MemoryKind, type MemoryOrigin, type MemoryStatus, type MemoryVersion } from './schema/index.js';
export interface Source { conversation_id?: string | null; message_id?: number | null; task_id?: string | null }
export interface Signed { author: string; origin: MemoryOrigin; accepted?: boolean; from?: Source }
export type PageSource = Pick<MemoryVersion, 'origin' | 'author' | 'conversation_id' | 'message_id' | 'task_id' | 'ts' | 'version'>;
const TITLE_WEIGHT = 5;
const CONFIRMER = 'operator';
export const everyMemory = (): MemoryEntry[] => orm.select().from(memory).all();
export const listMemory = (projectId: string): MemoryEntry[] => orm.select().from(memory).where(eq(memory.project_id, projectId)).orderBy(desc(memory.updated)).all();
export function matchMemory(projectId: string, match: string, limit: number): MemoryEntry[] {
  return orm.select({ page: memory }).from(memory).innerJoin(sql`memory_fts`, sql`memory.rowid = memory_fts.rowid`).where(and(sql`memory_fts MATCH ${match}`, eq(memory.project_id, projectId))).orderBy(sql`bm25(memory_fts, ${sql.raw(String(TITLE_WEIGHT))}, 1)`).limit(limit).all().map(({ page }) => page);
}
export const taskDiagrams = (taskId: string): MemoryEntry[] => orm.select().from(memory).where(and(eq(memory.task_id, taskId), eq(memory.kind, 'diagram'))).orderBy(memory.created).all();
export const taskPages = (taskId: string): MemoryEntry[] => orm.select().from(memory).where(and(eq(memory.task_id, taskId), ne(memory.kind, 'diagram'))).orderBy(memory.created).all();
export const getMemory = (id: string): MemoryEntry | undefined => orm.select().from(memory).where(eq(memory.id, id)).get();
export const listMemoryVersions = (id: string): MemoryVersion[] => orm.select().from(memoryVersions).where(eq(memoryVersions.memory_id, id)).orderBy(desc(memoryVersions.version)).all();
export const getMemoryVersion = (id: string, version: number): MemoryVersion | undefined => orm.select().from(memoryVersions).where(and(eq(memoryVersions.memory_id, id), eq(memoryVersions.version, version))).get();
const keepVersion = (e: MemoryEntry, signed?: Signed & { task_id?: string | null }) => {
  const from = signed?.from;
  orm.insert(memoryVersions).values({ memory_id: e.id, version: e.version, title: e.title, body: e.body, author: e.author, task_id: signed ? from?.task_id ?? signed.task_id ?? null : e.task_id, ts: e.updated, origin: signed?.origin ?? '', conversation_id: from?.conversation_id ?? null, message_id: from?.message_id ?? null, confirmed: e.confirmed }).onConflictDoNothing().run();
};
export const changedIn = (conversationId: string, origin: MemoryOrigin, since: number): MemoryEntry[] => {
  const ids = orm.selectDistinct({ id: memoryVersions.memory_id }).from(memoryVersions).where(and(eq(memoryVersions.conversation_id, conversationId), eq(memoryVersions.origin, origin), gte(memoryVersions.ts, since))).all();
  return ids.flatMap(({ id }) => getMemory(id) ?? []);
};
export const pageSources = (projectId: string): Map<string, PageSource> => new Map(orm.select({ id: memory.id, origin: memoryVersions.origin, author: memoryVersions.author, conversation_id: memoryVersions.conversation_id, message_id: memoryVersions.message_id, task_id: memoryVersions.task_id, ts: memoryVersions.ts, version: memoryVersions.version })
  .from(memory).innerJoin(memoryVersions, and(eq(memoryVersions.memory_id, memory.id), eq(memoryVersions.version, memory.version))).where(eq(memory.project_id, projectId)).all().map(({ id, ...source }) => [id, source]));
export const lastConfirmed = (id: string, below: number): MemoryVersion | undefined => orm.select().from(memoryVersions)
  .where(and(eq(memoryVersions.memory_id, id), lt(memoryVersions.version, below), or(eq(memoryVersions.confirmed, 1), eq(memoryVersions.origin, 'person')))).orderBy(desc(memoryVersions.version)).limit(1).get();
const pageChanged = (e: MemoryEntry, author = e.author) => announce({ type: 'memory', project_id: e.project_id, id: e.id, author, version: e.version });

export function saveMemory(entry: Signed & { id?: string; project_id: string; kind: MemoryKind; title: string; body: string; task_id?: string | null; status?: MemoryStatus; parent_id?: string | null; as?: string }): MemoryEntry {
  const now = Date.now();
  const confirmed = entry.origin === 'person' || entry.accepted ? 1 : 0;
  const existing = entry.id ? getMemory(entry.id) : entry.kind === 'plan' ? orm.select().from(memory).where(and(eq(memory.project_id, entry.project_id), eq(memory.kind, 'plan'))).get() : undefined;
  if (existing && existing.project_id === entry.project_id) {
    const status = entry.status ?? existing.status;
    if (existing.kind === entry.kind && existing.title === entry.title && existing.body === entry.body && existing.status === status) return existing;
    keepVersion(existing);
    const saved = orm.update(memory).set({ kind: entry.kind, title: entry.title, body: entry.body, author: entry.author, confirmed, status, version: existing.version + 1, updated: now }).where(eq(memory.id, existing.id)).returning().get();
    if (!saved) throw new Error(`page ${existing.id} is gone`);
    keepVersion(saved, entry);
    pageChanged(saved);
    return saved;
  }
  const id = entry.as ?? newId();
  const parent = entry.parent_id ? getMemory(entry.parent_id) : undefined;
  const parentId = parent && parent.project_id === entry.project_id ? parent.id : null;
  const saved = orm.insert(memory).values({ id, project_id: entry.project_id, kind: entry.kind, title: entry.title, body: entry.body, author: entry.author, origin: entry.origin, confirmed, task_id: entry.task_id ?? null, created: now, updated: now, parent_id: parentId, position: now }).returning().get();
  keepVersion(saved, entry);
  pageChanged(saved);
  return saved;
}
export function confirmMemory(id: string) {
  const saved = orm.update(memory).set({ confirmed: 1 }).where(eq(memory.id, id)).returning().get();
  if (saved) orm.update(memoryVersions).set({ confirmed: 1 }).where(and(eq(memoryVersions.memory_id, id), eq(memoryVersions.version, saved.version))).run();
  if (saved) pageChanged(saved, CONFIRMER);
  return saved;
}
export function setPageData(id: string, f: { properties?: string; props?: string; layout?: string }) {
  const saved = Object.keys(f).length ? orm.update(memory).set(f).where(eq(memory.id, id)).returning().get() : getMemory(id);
  if (saved) pageChanged(saved);
}
export function placeMemory(id: string, f: { parent_id?: string | null; position?: number; pinned?: boolean; icon?: string }) {
  const entry = getMemory(id);
  if (!entry) return;
  if (f.parent_id !== undefined) {
    for (let at = f.parent_id ? getMemory(f.parent_id) : undefined; at; at = at.parent_id ? getMemory(at.parent_id) : undefined) if (at.id === id) throw new Error('a page cannot be moved under itself');
    const parent = f.parent_id ? getMemory(f.parent_id) : undefined;
    orm.update(memory).set({ parent_id: parent && parent.project_id === entry.project_id ? parent.id : null, position: f.position ?? Date.now() }).where(eq(memory.id, id)).run();
  } else if (f.position !== undefined) orm.update(memory).set({ position: f.position }).where(eq(memory.id, id)).run();
  if (f.icon !== undefined) orm.update(memory).set({ icon: f.icon }).where(eq(memory.id, id)).run();
  if (f.pinned !== undefined) orm.update(memory).set({ pinned: f.pinned ? 1 : 0 }).where(eq(memory.id, id)).run();
  announce({ type: 'memory', project_id: entry.project_id });
}
export function deleteMemory(id: string) {
  const entry = getMemory(id);
  if (!entry) return;
  orm.transaction((tx) => {
    tx.update(memory).set({ parent_id: entry.parent_id }).where(eq(memory.parent_id, id)).run();
    tx.delete(memory).where(eq(memory.id, id)).run();
  });
  announce({ type: 'memory', project_id: entry.project_id });
}
