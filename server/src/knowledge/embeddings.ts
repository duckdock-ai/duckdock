import OpenAI from 'openai';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { embedderSettings } from '../settings/config.js';
import { cachedVectors, chunkStats, flaggedChunks, type KnowledgeSourceId, embeddedChunks, getConnection, keepVector, listConnections, markRefused, pendingChunks, saveEmbedding, trimVectorCache, type Chunk, type ChunkStats, type Connection } from '../db.js';
import { announce, onAnnounced } from '../platform/bus.js';
import { cache } from '../platform/cache.js';
import { NO_KEY, open } from '../agents/connections.js';
import { DUCKDOCK_RUNTIME, providerSpec } from '../agents/providers.shared.js';
import { termsStatus, type TermsStatus } from './terms.js';

const EMBED_MS = 90_000;
const BATCH_INPUTS = 64;
const FLOAT_BYTES = 4;
const CACHED_VECTORS = 50_000;
const PROJECTS_IN_MEMORY = 16;
const ONE_INPUT = 1;
const HALF = 2;
const PROBE = 'DuckDock';

const state: { filling: boolean; error: string } = { filling: false, error: '' };

export interface Embedder { connection: Connection; model: string; key: string }
const LOOPBACK = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1|0\.0\.0\.0)$/i;
const LOCAL_SUFFIX = '.localhost';
export function onThisMachine(baseUrl: string): boolean {
  if (!URL.canParse(baseUrl)) return false;
  const host = new URL(baseUrl).hostname;
  return LOOPBACK.test(host) || host.endsWith(LOCAL_SUFFIX);
}
export const embeds = (c: Connection): boolean => c.runtime === DUCKDOCK_RUNTIME && c.auth === 'endpoint' && URL.canParse(c.base_url);
export function embedderNow(): Embedder | null {
  const { connectionId, model } = embedderSettings();
  const connection = getConnection(connectionId);
  return connection && model && embeds(connection) ? { connection, model, key: `${connection.id}/${model}` } : null;
}
export const embedderOn = (): boolean => embedderNow() !== null;

const sdkOf = (c: Connection) => new OpenAI({ baseURL: c.base_url, apiKey: c.secret ? open(c.secret) : NO_KEY, maxRetries: 0, timeout: EMBED_MS });
async function embedWith(embedder: Pick<Embedder, 'connection' | 'model'>, texts: string[]): Promise<Float32Array[]> {
  const reply = await sdkOf(embedder.connection).embeddings.create({ model: embedder.model, input: texts, encoding_format: 'float' });
  const vectors = [...reply.data].sort((a, b) => a.index - b.index);
  if (vectors.length !== texts.length) throw new Error('the embedding service answered with a different number of vectors');
  return vectors.map((v) => Float32Array.from(v.embedding));
}

const NO_TERMS = '-';
const textOf = (c: Pick<Chunk, 'title' | 'heading' | 'text' | 'terms' | 'terms_by'>) => [c.title, c.heading, c.text, c.terms_by && c.terms_by !== NO_TERMS ? c.terms : ''].filter(Boolean).join('\n');
const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');
const toBytes = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
const toVector = (b: Uint8Array) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), 0, b.byteLength / FLOAT_BYTES);
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

class ServiceDown extends Error {}
async function embedBatch(embedder: Embedder, chunks: Chunk[]): Promise<void> {
  const texts = chunks.map(textOf);
  try {
    const vectors = await embedWith(embedder, texts);
    chunks.forEach((chunk, i) => {
      const vector = vectors[i];
      if (!vector) return;
      saveEmbedding(chunk.id, embedder.key, toBytes(vector));
      keepVector(embedder.key, hashOf(texts[i] ?? ''), toBytes(vector));
    });
  } catch (e) {
    if (chunks.length === ONE_INPUT) {
      await embedWith(embedder, [PROBE]).catch((down: unknown) => { throw new ServiceDown(messageOf(down)); });
      const [chunk] = chunks;
      if (chunk) markRefused(chunk.id, embedder.key);
      state.error = messageOf(e);
      return;
    }
    const middle = Math.ceil(chunks.length / HALF);
    await embedBatch(embedder, chunks.slice(0, middle));
    await embedBatch(embedder, chunks.slice(middle));
  }
}

function fromCache(embedder: Embedder, chunks: Chunk[]): Chunk[] {
  const hashes = new Map(chunks.map((chunk) => [chunk.id, hashOf(textOf(chunk))]));
  const kept = cachedVectors(embedder.key, [...hashes.values()]);
  return chunks.filter((chunk) => {
    const vector = kept.get(hashes.get(chunk.id) ?? '');
    if (vector) saveEmbedding(chunk.id, embedder.key, vector);
    return !vector;
  });
}

const sameEmbedder = (embedder: Embedder) => embedderNow()?.key === embedder.key;
async function fill(embedder: Embedder): Promise<void> {
  try {
    state.error = '';
    for (let batch = pendingChunks(embedder.key, BATCH_INPUTS); batch.length && sameEmbedder(embedder); batch = pendingChunks(embedder.key, BATCH_INPUTS)) {
      const left = fromCache(embedder, batch);
      if (left.length) await embedBatch(embedder, left);
      announce({ type: 'knowledge_index' });
    }
    trimVectorCache(CACHED_VECTORS);
  } catch (e) {
    state.error = messageOf(e);
    announce({ type: 'knowledge_index' });
  }
}
const filling: { running: Promise<void> | null; again: boolean } = { running: null, again: false };
async function fillWhileAsked(): Promise<void> {
  do {
    filling.again = false;
    const embedder = embedderNow();
    if (!embedder) return;
    await fill(embedder);
  } while (filling.again);
}
export function fillEmbeddings(): Promise<void> {
  if (filling.running) { filling.again = true; return filling.running; }
  if (!embedderOn()) return Promise.resolve();
  state.filling = true;
  filling.running = fillWhileAsked().finally(() => { state.filling = false; filling.running = null; });
  return filling.running;
}

interface Matrix { ids: number[]; sources: KnowledgeSourceId[]; norms: Float32Array; vectors: Float32Array[] }
const matrices = cache<Matrix>({ name: 'knowledge.vectors', maxEntries: PROJECTS_IN_MEMORY, dropOn: (drop) => ({ knowledge_index: () => drop(), memory: () => drop(), state: () => drop() }) });
const normOf = (v: Float32Array) => { let sum = 0; for (const x of v) sum += x * x; return Math.sqrt(sum); };
function matrixOf(projectId: string, key: string): Matrix {
  const id = `${projectId}:${key}`;
  const held = matrices.get(id);
  if (held) return held;
  const rows = embeddedChunks(projectId, key).flatMap((c) => (c.embedding ? [{ id: c.id, source: c.source, vector: toVector(c.embedding) }] : []));
  return matrices.set(id, { ids: rows.map((r) => r.id), sources: rows.map((r) => r.source), vectors: rows.map((r) => r.vector), norms: Float32Array.from(rows.map((r) => normOf(r.vector))) });
}
function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i] ?? 0) * (b[i] ?? 0);
  return sum;
}

export interface Near { id: number; near: number }
export async function nearestChunks(projectId: string, query: string, limit: number, only: KnowledgeSourceId[] = []): Promise<Near[]> {
  const embedder = embedderNow();
  if (!embedder) return [];
  const [asked] = await embedWith(embedder, [query]);
  if (!asked) return [];
  const askedNorm = normOf(asked);
  const { ids, sources, vectors, norms } = matrixOf(projectId, embedder.key);
  const scored: Near[] = [];
  vectors.forEach((vector, i) => {
    const norm = norms[i] ?? 0;
    const id = ids[i];
    const source = sources[i];
    if (only.length && (!source || !only.includes(source))) return;
    if (id !== undefined && vector.length === asked.length && norm && askedNorm) scored.push({ id, near: dot(asked, vector) / (norm * askedNorm) });
  });
  return scored.sort((a, b) => b.near - a.near).slice(0, limit);
}

const FLAGGED_SHOWN = 10;
export interface IndexStatus extends ChunkStats, TermsStatus { model: string; connection: string; local: boolean; filling: boolean; error: string; flagged: { ref: string; title: string; flag: string }[] }
export function indexStatus(projectId: string): IndexStatus {
  const embedder = embedderNow();
  const key = embedder?.key ?? '';
  return { ...chunkStats(projectId, key), ...termsStatus(), model: embedder?.model ?? '', connection: embedder?.connection.name ?? '', local: embedder ? onThisMachine(embedder.connection.base_url) : true, filling: state.filling, error: embedder ? state.error : '', flagged: flaggedChunks(projectId, FLAGGED_SHOWN) };
}

const refill = () => { void fillEmbeddings(); };
onAnnounced({ memory: refill, state: refill, knowledge_index: () => { if (!state.error) refill(); } });
export const startEmbeddings = refill;

const LOOK_MS = 4000;
const SUGGESTED = 'bge-m3';
const EMBEDS = 'embedding';
const DEFAULT_TAG = /:latest$/;
const OLLAMA_OPENAI_PATH = /\/v1\/?$/;
const Tags = z.object({ models: z.array(z.object({ name: z.string(), size: z.number().default(0) })) });
const Shown = z.object({ capabilities: z.array(z.string()).optional() });
const at = (origin: string, path: string) => `${origin.replace(/\/+$/, '')}${path}`;
export const ollamaOrigin = (baseUrl: string): string => baseUrl.replace(OLLAMA_OPENAI_PATH, '');

async function ollamaEmbeds(origin: string, name: string): Promise<boolean> {
  const reply = await fetch(at(origin, '/api/show'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(LOOK_MS) });
  const shown = Shown.safeParse(reply.ok ? await reply.json() : {});
  return !shown.success || !shown.data.capabilities || shown.data.capabilities.includes(EMBEDS);
}
export async function ollamaModels(origin: string): Promise<{ name: string; bytes: number }[]> {
  const reply = await fetch(at(origin, '/api/tags'), { signal: AbortSignal.timeout(LOOK_MS) });
  if (!reply.ok) throw new Error(String(reply.status));
  const { models } = Tags.parse(await reply.json());
  const able = await Promise.all(models.map((x) => ollamaEmbeds(origin, x.name)));
  return models.filter((_, i) => able[i]).map((x) => ({ name: x.name.replace(DEFAULT_TAG, ''), bytes: x.size }));
}
const OLLAMA = 'ollama-openai';
async function servedModels(c: Connection): Promise<{ name: string; bytes: number }[]> {
  if (c.provider === OLLAMA) return ollamaModels(ollamaOrigin(c.base_url));
  const names: { name: string; bytes: number }[] = [];
  for await (const model of sdkOf(c).models.list()) names.push({ name: model.id, bytes: 0 });
  return names.sort((a, b) => a.name.localeCompare(b.name));
}

export interface EmbedConnection { id: string; name: string; local: boolean }
export const embedConnections = (): EmbedConnection[] => listConnections().filter(embeds).map((c) => ({ id: c.id, name: c.name, local: onThisMachine(c.base_url) }));
export const ollamaHere = (): string => ollamaOrigin(providerSpec(OLLAMA)?.baseUrl ?? '');

export interface FoundEmbedders { reachable: boolean; error: string; suggested: string; local: boolean; models: { name: string; bytes: number }[] }
export async function findEmbedders(connectionId: string): Promise<FoundEmbedders> {
  const connection = getConnection(connectionId);
  if (!connection || !embeds(connection)) return { reachable: false, error: '', suggested: SUGGESTED, local: true, models: [] };
  const local = onThisMachine(connection.base_url);
  try {
    return { reachable: true, error: '', suggested: SUGGESTED, local, models: await servedModels(connection) };
  } catch (e) {
    return { reachable: false, error: messageOf(e), suggested: SUGGESTED, local, models: [] };
  }
}
export const suggestedEmbedder = SUGGESTED;

export interface EmbedderCheck { ok: boolean; dimensions: number; ms: number; error: string }
export async function checkEmbedder(asked: { connectionId: string; model: string }): Promise<EmbedderCheck> {
  const started = Date.now();
  const connection = getConnection(asked.connectionId);
  try {
    if (!connection || !embeds(connection)) throw new Error('the connection does not speak the OpenAI API');
    const [vector] = await embedWith({ connection, model: asked.model }, [PROBE]);
    if (!vector?.length) throw new Error('the embedding service answered with an empty vector');
    return { ok: true, dimensions: vector.length, ms: Date.now() - started, error: '' };
  } catch (e) {
    return { ok: false, dimensions: 0, ms: Date.now() - started, error: messageOf(e) };
  }
}
