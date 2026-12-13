import { z } from 'zod';
import { embedderSettings } from '../settings/config.js';
import { chunkStats, embeddedChunks, markRefused, pendingChunks, saveEmbedding, type Chunk, type ChunkStats } from '../db.js';
import { announce, onAnnounced } from '../platform/bus.js';
import { termsStatus, type TermsStatus } from './terms.js';

const EMBED_MS = 90_000;
const BATCH = 16;
const FLOAT_BYTES = 4;
const ERROR_CHARS = 200;
const Reply = z.object({ embeddings: z.array(z.array(z.number())) });

const state: { filling: boolean; error: string } = { filling: false, error: '' };

export const embedderOn = (): boolean => embedderSettings().model !== '';
const textOf = (c: Pick<Chunk, 'title' | 'heading' | 'text'>) => [c.title, c.heading, c.text].filter(Boolean).join('\n');

interface Embedder { model: string; url: string }
const at = (url: string, path: string) => `${url.replace(/\/+$/, '')}${path}`;
const embed = (texts: string[]) => embedWith(embedderSettings(), texts);
async function embedWith({ model, url }: Embedder, texts: string[]): Promise<Float32Array[]> {
  const reply = await fetch(at(url, '/api/embed'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, input: texts }), signal: AbortSignal.timeout(EMBED_MS) });
  if (!reply.ok) throw new Error(`${reply.status} ${(await reply.text()).slice(0, ERROR_CHARS)}`);
  const parsed = Reply.parse(await reply.json());
  if (parsed.embeddings.length !== texts.length) throw new Error('the embedding service answered with a different number of vectors');
  return parsed.embeddings.map((v) => Float32Array.from(v));
}

const answers = (model: string) => embed([model]);
async function embedOne(chunk: Chunk, model: string): Promise<void> {
  try {
    const [vector] = await embed([textOf(chunk)]);
    if (vector) saveEmbedding(chunk.id, model, toBytes(vector));
  } catch (e) {
    await answers(model);
    markRefused(chunk.id, model);
    state.error = e instanceof Error ? e.message : String(e);
  }
}

const toBytes = (v: Float32Array) => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
const toVector = (b: Uint8Array) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), 0, b.byteLength / FLOAT_BYTES);

export async function fillEmbeddings(): Promise<void> {
  if (state.filling || !embedderOn()) return;
  state.filling = true;
  const { model } = embedderSettings();
  try {
    state.error = '';
    for (let batch = pendingChunks(model, BATCH); batch.length && embedderSettings().model === model; batch = pendingChunks(model, BATCH)) {
      await answers(model);
      for (const chunk of batch) await embedOne(chunk, model);
      announce({ type: 'knowledge_index' });
    }
  } catch (e) {
    state.error = e instanceof Error ? e.message : String(e);
    announce({ type: 'knowledge_index' });
  } finally {
    state.filling = false;
  }
}

function cosine(a: Float32Array, b: Float32Array): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { const x = a[i] ?? 0, y = b[i] ?? 0; dot += x * y; na += x * x; nb += y * y; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export type NearChunk = Chunk & { near: number };
export async function nearestChunks(projectId: string, query: string, limit: number): Promise<NearChunk[]> {
  const { model } = embedderSettings();
  const [asked] = await embed([query]);
  if (!asked) return [];
  const scored = embeddedChunks(projectId, model).flatMap((c) => (c.embedding && c.embedding.byteLength === asked.byteLength ? [{ ...c, near: cosine(asked, toVector(c.embedding)) }] : []));
  return scored.sort((a, b) => b.near - a.near).slice(0, limit);
}

export interface IndexStatus extends ChunkStats, TermsStatus { model: string; filling: boolean; error: string }
export function indexStatus(projectId: string): IndexStatus {
  const { model } = embedderSettings();
  return { ...chunkStats(projectId, model), ...termsStatus(), model, filling: state.filling, error: model ? state.error : '' };
}

const refill = () => { void fillEmbeddings(); };
onAnnounced({ memory: refill, state: refill });
void fillEmbeddings();

const LOOK_MS = 4000;
const SUGGESTED = 'bge-m3';
const EMBEDS = 'embedding';
const DEFAULT_TAG = /:latest$/;
const Tags = z.object({ models: z.array(z.object({ name: z.string(), size: z.number().default(0) })) });
const Shown = z.object({ capabilities: z.array(z.string()).optional() });

async function embeds(url: string, name: string): Promise<boolean> {
  const reply = await fetch(at(url, '/api/show'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(LOOK_MS) });
  const shown = Shown.safeParse(reply.ok ? await reply.json() : {});
  return !shown.success || !shown.data.capabilities || shown.data.capabilities.includes(EMBEDS);
}

export interface FoundEmbedders { reachable: boolean; error: string; suggested: string; models: { name: string; bytes: number }[] }
export async function findEmbedders(url: string): Promise<FoundEmbedders> {
  try {
    const reply = await fetch(at(url, '/api/tags'), { signal: AbortSignal.timeout(LOOK_MS) });
    if (!reply.ok) throw new Error(String(reply.status));
    const { models } = Tags.parse(await reply.json());
    const able = await Promise.all(models.map((x) => embeds(url, x.name)));
    return { reachable: true, error: '', suggested: SUGGESTED, models: models.filter((_, i) => able[i]).map((x) => ({ name: x.name.replace(DEFAULT_TAG, ''), bytes: x.size })) };
  } catch (e) {
    return { reachable: false, error: e instanceof Error ? e.message : String(e), suggested: SUGGESTED, models: [] };
  }
}

export interface EmbedderCheck { ok: boolean; dimensions: number; ms: number; error: string }
export async function checkEmbedder(embedder: Embedder): Promise<EmbedderCheck> {
  const started = Date.now();
  try {
    const [vector] = await embedWith(embedder, ['DuckDock']);
    if (!vector?.length) throw new Error('the embedding service answered with an empty vector');
    return { ok: true, dimensions: vector.length, ms: Date.now() - started, error: '' };
  } catch (e) {
    return { ok: false, dimensions: 0, ms: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
  }
}
