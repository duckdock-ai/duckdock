import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import './core.js';
import { orm } from './connection.js';
import { embeddingCache, knowledgeChunks, knowledgeItems, pictureReadings, type Chunk, type KnowledgeItem, type KnowledgeSourceId, type PictureReading } from './schema/index.js';
import type { PictureRead } from '../knowledge/documentShapes.shared.js';

export type { Chunk, KnowledgeItem, KnowledgeItemState, KnowledgeSourceId, PictureReading } from './schema/index.js';
export { KNOWLEDGE_SOURCES } from './schema/index.js';
export type ChunkDraft = Pick<Chunk, 'section' | 'part' | 'heading' | 'text' | 'hash'> & Partial<Pick<Chunk, 'pages' | 'flag'>>;
export interface ChunkOwner { project_id: string; source: KnowledgeSourceId; ref: string; title: string; changed: number }

const TITLE_WEIGHT = 5;
const HEADING_WEIGHT = 3;
const TERMS_WEIGHT = 2;
const NO_EMBEDDING = Buffer.alloc(0);

const ownedBy = (projectId: string, source: KnowledgeSourceId, ref: string) => and(eq(knowledgeChunks.project_id, projectId), eq(knowledgeChunks.source, source), eq(knowledgeChunks.ref, ref));
export const refChunks = (projectId: string, source: KnowledgeSourceId, ref: string): Chunk[] => orm.select().from(knowledgeChunks).where(ownedBy(projectId, source, ref)).orderBy(asc(knowledgeChunks.id)).all();

export function replaceChunks(owner: ChunkOwner, drafts: ChunkDraft[]): void {
  const old = refChunks(owner.project_id, owner.source, owner.ref);
  const kept = new Set<number>();
  orm.transaction((tx) => {
    for (const draft of drafts) {
      const same = old.find((o) => !kept.has(o.id) && o.hash === draft.hash && o.section === draft.section && o.part === draft.part && o.title === owner.title);
      if (same) { kept.add(same.id); if (same.changed !== owner.changed || same.flag !== (draft.flag ?? '')) tx.update(knowledgeChunks).set({ changed: owner.changed, flag: draft.flag ?? '' }).where(eq(knowledgeChunks.id, same.id)).run(); continue; }
      tx.insert(knowledgeChunks).values({ ...draft, project_id: owner.project_id, source: owner.source, ref: owner.ref, title: owner.title, changed: owner.changed }).run();
    }
    for (const o of old) if (!kept.has(o.id)) tx.delete(knowledgeChunks).where(eq(knowledgeChunks.id, o.id)).run();
  });
}
export const dropChunks = (projectId: string, source: KnowledgeSourceId, ref: string) => { orm.delete(knowledgeChunks).where(ownedBy(projectId, source, ref)).run(); };
export function dropRef(source: KnowledgeSourceId, ref: string): void {
  orm.delete(knowledgeChunks).where(and(eq(knowledgeChunks.source, source), eq(knowledgeChunks.ref, ref))).run();
  orm.delete(knowledgeItems).where(and(eq(knowledgeItems.source, source), eq(knowledgeItems.ref, ref))).run();
}
export const sourceOfRef = (projectId: string, ref: string): KnowledgeSourceId | undefined => orm.select({ source: knowledgeChunks.source }).from(knowledgeChunks).where(and(eq(knowledgeChunks.project_id, projectId), eq(knowledgeChunks.ref, ref))).limit(1).get()?.source;

export type FoundChunk = Chunk & { rank: number };
const inSources = (sources: KnowledgeSourceId[]) => (sources.length ? inArray(knowledgeChunks.source, sources) : undefined);
export function matchChunks(projectId: string, match: string, limit: number, sources: KnowledgeSourceId[] = []): FoundChunk[] {
  const rank = sql<number>`bm25(knowledge_chunks_fts, ${sql.raw(String(TITLE_WEIGHT))}, ${sql.raw(String(HEADING_WEIGHT))}, 1, ${sql.raw(String(TERMS_WEIGHT))})`.mapWith(Number);
  return orm.select({ chunk: knowledgeChunks, rank }).from(knowledgeChunks).innerJoin(sql`knowledge_chunks_fts`, sql`${knowledgeChunks.id} = knowledge_chunks_fts.rowid`).where(and(sql`knowledge_chunks_fts MATCH ${match}`, eq(knowledgeChunks.project_id, projectId), inSources(sources))).orderBy(rank).limit(limit).all().map(({ chunk, rank: found }) => ({ ...chunk, rank: found }));
}

export interface ChunkStats { pages: number; chunks: number; embedded: number; refused: number; termed: number; bytes: number }
const counted = (expression: ReturnType<typeof sql>) => sql<number>`coalesce(${expression}, 0)`.mapWith(Number);
export function chunkStats(projectId: string, model: string): ChunkStats {
  const row = orm.select({
    pages: counted(sql`count(DISTINCT ${knowledgeChunks.source} || ${knowledgeChunks.ref})`),
    chunks: counted(sql`count(*)`),
    embedded: counted(sql`sum(CASE WHEN length(${knowledgeChunks.embedding}) > 0 AND ${knowledgeChunks.model} = ${model} THEN 1 ELSE 0 END)`),
    refused: counted(sql`sum(CASE WHEN length(${knowledgeChunks.embedding}) = 0 AND ${knowledgeChunks.model} = ${model} THEN 1 ELSE 0 END)`),
    termed: counted(sql`sum(CASE WHEN ${knowledgeChunks.terms_by} != '' THEN 1 ELSE 0 END)`),
    bytes: counted(sql`sum(length(${knowledgeChunks.text}) + length(${knowledgeChunks.terms}) + coalesce(length(${knowledgeChunks.embedding}), 0))`),
  }).from(knowledgeChunks).where(eq(knowledgeChunks.project_id, projectId)).get();
  return row ?? { pages: 0, chunks: 0, embedded: 0, refused: 0, termed: 0, bytes: 0 };
}

export const pendingChunks = (model: string, limit: number): Chunk[] => orm.select().from(knowledgeChunks).where(or(isNull(knowledgeChunks.embedding), ne(knowledgeChunks.model, model))).orderBy(asc(knowledgeChunks.id)).limit(limit).all();
export const saveEmbedding = (id: number, model: string, embedding: Uint8Array) => { orm.update(knowledgeChunks).set({ model, embedding: Buffer.from(embedding) }).where(eq(knowledgeChunks.id, id)).run(); };
export const embeddedChunks = (projectId: string, model: string): Chunk[] => orm.select().from(knowledgeChunks).where(and(eq(knowledgeChunks.project_id, projectId), eq(knowledgeChunks.model, model), gt(sql`length(${knowledgeChunks.embedding})`, 0))).all();
export const markRefused = (id: number, model: string) => { orm.update(knowledgeChunks).set({ model, embedding: NO_EMBEDDING }).where(eq(knowledgeChunks.id, id)).run(); };
export const chunksWithoutTerms = (limit: number): Chunk[] => orm.select().from(knowledgeChunks).where(eq(knowledgeChunks.terms_by, '')).orderBy(asc(knowledgeChunks.id)).limit(limit).all();
export const saveTerms = (id: number, by: string, terms: string) => { orm.update(knowledgeChunks).set({ terms, terms_by: by, model: '', embedding: null }).where(eq(knowledgeChunks.id, id)).run(); };
export const refOutline = (projectId: string, source: KnowledgeSourceId, ref: string): string[] => [...new Set(orm.select({ heading: knowledgeChunks.heading, pages: knowledgeChunks.pages }).from(knowledgeChunks).where(ownedBy(projectId, source, ref)).orderBy(asc(knowledgeChunks.id)).all().map((row) => row.heading || (row.pages ? `page ${row.pages}` : '')).filter(Boolean))];
export const flaggedChunks = (projectId: string, limit: number): { ref: string; title: string; flag: string }[] => orm.selectDistinct({ ref: knowledgeChunks.ref, title: knowledgeChunks.title, flag: knowledgeChunks.flag }).from(knowledgeChunks).where(and(eq(knowledgeChunks.project_id, projectId), ne(knowledgeChunks.flag, ''))).limit(limit).all();
export const chunksById = (ids: number[]): Chunk[] => (ids.length ? orm.select().from(knowledgeChunks).where(inArray(knowledgeChunks.id, ids)).all() : []);

export const cachedVectors = (embedder: string, hashes: string[]): Map<string, Uint8Array> => {
  if (!hashes.length) return new Map();
  const rows = orm.select({ hash: embeddingCache.hash, vector: embeddingCache.vector }).from(embeddingCache).where(and(eq(embeddingCache.embedder, embedder), inArray(embeddingCache.hash, hashes))).all();
  return new Map(rows.map((row) => [row.hash, row.vector]));
};
export const keepVector = (embedder: string, hash: string, vector: Uint8Array) => {
  orm.insert(embeddingCache).values({ embedder, hash, vector: Buffer.from(vector), used: Date.now() }).onConflictDoUpdate({ target: [embeddingCache.embedder, embeddingCache.hash], set: { used: Date.now() } }).run();
};
export function trimVectorCache(most: number): void {
  const edge = orm.select({ used: embeddingCache.used }).from(embeddingCache).orderBy(desc(embeddingCache.used)).limit(1).offset(most).get();
  if (edge) orm.delete(embeddingCache).where(lte(embeddingCache.used, edge.used)).run();
}

const itemOf = (projectId: string, source: KnowledgeSourceId, ref: string) => and(eq(knowledgeItems.project_id, projectId), eq(knowledgeItems.source, source), eq(knowledgeItems.ref, ref));
export const knowledgeItemsOf = (projectId: string, source: KnowledgeSourceId): KnowledgeItem[] => orm.select().from(knowledgeItems).where(and(eq(knowledgeItems.project_id, projectId), eq(knowledgeItems.source, source))).orderBy(asc(knowledgeItems.ref)).all();
export const knowledgeItem = (projectId: string, source: KnowledgeSourceId, ref: string): KnowledgeItem | undefined => orm.select().from(knowledgeItems).where(itemOf(projectId, source, ref)).get();
export function keepKnowledgeItem(item: Omit<KnowledgeItem, 'indexed' | 'report'> & { report?: string }): void {
  const row = { ...item, report: item.report ?? '', indexed: Date.now() };
  orm.insert(knowledgeItems).values(row).onConflictDoUpdate({ target: [knowledgeItems.project_id, knowledgeItems.source, knowledgeItems.ref], set: row }).run();
}
export function dropKnowledgeItems(projectId: string, source: KnowledgeSourceId, keep: string[]): string[] {
  const gone = orm.select({ ref: knowledgeItems.ref }).from(knowledgeItems).where(and(eq(knowledgeItems.project_id, projectId), eq(knowledgeItems.source, source), keep.length ? notInArray(knowledgeItems.ref, keep) : undefined)).all().map((row) => row.ref);
  for (const ref of gone) { orm.delete(knowledgeItems).where(itemOf(projectId, source, ref)).run(); dropChunks(projectId, source, ref); }
  return gone;
}

export const pictureReading = (hash: string, read: PictureRead): PictureReading | undefined => orm.select().from(pictureReadings).where(and(eq(pictureReadings.hash, hash), eq(pictureReadings.read, read))).get();
export function keepPictureReading(reading: Omit<PictureReading, 'at'>): void {
  const row = { ...reading, at: Date.now() };
  orm.insert(pictureReadings).values(row).onConflictDoUpdate({ target: [pictureReadings.hash, pictureReadings.read], set: row }).run();
}
