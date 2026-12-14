import { and, asc, desc, eq, gt, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import './core.js';
import { orm } from './connection.js';
import { embeddingCache, memoryChunks, type Chunk } from './schema/index.js';

export type { Chunk } from './schema/index.js';
export type ChunkDraft = Pick<Chunk, 'section' | 'part' | 'heading' | 'text' | 'hash'>;
export interface ChunkPage { id: string; project_id: string; title: string }

const TITLE_WEIGHT = 5;
const HEADING_WEIGHT = 3;
const TERMS_WEIGHT = 2;
const NO_EMBEDDING = Buffer.alloc(0);

export const pageChunks = (memoryId: string): Chunk[] => orm.select().from(memoryChunks).where(eq(memoryChunks.memory_id, memoryId)).orderBy(asc(memoryChunks.id)).all();

export function replaceChunks(page: ChunkPage, drafts: ChunkDraft[]): void {
  const old = pageChunks(page.id);
  const kept = new Set<number>();
  orm.transaction((tx) => {
    for (const draft of drafts) {
      const same = old.find((o) => !kept.has(o.id) && o.hash === draft.hash && o.section === draft.section && o.part === draft.part);
      if (same) { kept.add(same.id); continue; }
      tx.insert(memoryChunks).values({ ...draft, memory_id: page.id, project_id: page.project_id, title: page.title }).run();
    }
    for (const o of old) if (!kept.has(o.id)) tx.delete(memoryChunks).where(eq(memoryChunks.id, o.id)).run();
  });
}

export type FoundChunk = Chunk & { rank: number };
export function matchChunks(projectId: string, match: string, limit: number): FoundChunk[] {
  const rank = sql<number>`bm25(memory_chunks_fts, ${sql.raw(String(TITLE_WEIGHT))}, ${sql.raw(String(HEADING_WEIGHT))}, 1, ${sql.raw(String(TERMS_WEIGHT))})`.mapWith(Number);
  return orm.select({ chunk: memoryChunks, rank }).from(memoryChunks).innerJoin(sql`memory_chunks_fts`, sql`${memoryChunks.id} = memory_chunks_fts.rowid`).where(and(sql`memory_chunks_fts MATCH ${match}`, eq(memoryChunks.project_id, projectId))).orderBy(rank).limit(limit).all().map(({ chunk, rank: found }) => ({ ...chunk, rank: found }));
}

export interface ChunkStats { pages: number; chunks: number; embedded: number; refused: number; termed: number; bytes: number }
const counted = (expression: ReturnType<typeof sql>) => sql<number>`coalesce(${expression}, 0)`.mapWith(Number);
export function chunkStats(projectId: string, model: string): ChunkStats {
  const row = orm.select({
    pages: counted(sql`count(DISTINCT ${memoryChunks.memory_id})`),
    chunks: counted(sql`count(*)`),
    embedded: counted(sql`sum(CASE WHEN length(${memoryChunks.embedding}) > 0 AND ${memoryChunks.model} = ${model} THEN 1 ELSE 0 END)`),
    refused: counted(sql`sum(CASE WHEN length(${memoryChunks.embedding}) = 0 AND ${memoryChunks.model} = ${model} THEN 1 ELSE 0 END)`),
    termed: counted(sql`sum(CASE WHEN ${memoryChunks.terms_by} != '' THEN 1 ELSE 0 END)`),
    bytes: counted(sql`sum(length(${memoryChunks.text}) + length(${memoryChunks.terms}) + coalesce(length(${memoryChunks.embedding}), 0))`),
  }).from(memoryChunks).where(eq(memoryChunks.project_id, projectId)).get();
  return row ?? { pages: 0, chunks: 0, embedded: 0, refused: 0, termed: 0, bytes: 0 };
}

export const pendingChunks = (model: string, limit: number): Chunk[] => orm.select().from(memoryChunks).where(or(isNull(memoryChunks.embedding), ne(memoryChunks.model, model))).orderBy(asc(memoryChunks.id)).limit(limit).all();
export const saveEmbedding = (id: number, model: string, embedding: Uint8Array) => { orm.update(memoryChunks).set({ model, embedding: Buffer.from(embedding) }).where(eq(memoryChunks.id, id)).run(); };
export const embeddedChunks = (projectId: string, model: string): Chunk[] => orm.select().from(memoryChunks).where(and(eq(memoryChunks.project_id, projectId), eq(memoryChunks.model, model), gt(sql`length(${memoryChunks.embedding})`, 0))).all();
export const markRefused = (id: number, model: string) => { orm.update(memoryChunks).set({ model, embedding: NO_EMBEDDING }).where(eq(memoryChunks.id, id)).run(); };
export const chunksWithoutTerms = (limit: number): Chunk[] => orm.select().from(memoryChunks).where(eq(memoryChunks.terms_by, '')).orderBy(asc(memoryChunks.id)).limit(limit).all();
export const saveTerms = (id: number, by: string, terms: string) => { orm.update(memoryChunks).set({ terms, terms_by: by }).where(eq(memoryChunks.id, id)).run(); };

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
export const chunksById = (ids: number[]): Chunk[] => (ids.length ? orm.select().from(memoryChunks).where(inArray(memoryChunks.id, ids)).all() : []);
