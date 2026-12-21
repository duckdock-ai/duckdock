import { readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { z } from 'zod';
import type { MachineFacts } from '../platform/machine.js';
import { readJson } from '../platform/stored.js';
import { LOCAL_CATALOG, type CatalogEntry } from './catalog.js';
import { budgetOf, fitOf, ladder, needBytes, type Budget } from './fit.js';
import { readHeader, SPLIT_PART, type GgufHeader, type Meta } from './gguf.js';
import { modelsDir, runtimesDir } from './localHome.js';
import { isDownloaded, modelPath } from './models.js';

export const LAUNCH_HEADROOM_BYTES = 1_073_741_824;
const BATCH = 2048;
const Q8_BLOCK = 32;
const F16_BYTES = 2;
const DECISION = '# duckdock-decision: ';
const NO_REVISION = '0000000000000000000000000000000000000000';
const NO_SHA256 = '0000000000000000000000000000000000000000000000000000000000000000';
const FIRST_PART = /-00001-of-\d{5}\.gguf$/;
const MOE_SPILL = 'blk\\.\\d+\\.ffn_.*_exps\\.weight=CPU';

export interface Planned { id: string; path: string; window: number; native: number; spilled: boolean; refused: boolean; keys: Record<string, string> }

const overridesShape = z.record(z.string(), z.number().int().positive());
export const overridesFile = (): string => join(runtimesDir(), 'window_overrides.json');
export const presetsFile = (): string => join(runtimesDir(), 'presets.ini');

export async function windowOverrides(): Promise<Record<string, number>> {
  return readJson(await readFile(overridesFile(), 'utf8').catch(() => ''), overridesShape, {});
}

export async function setWindowOverride(id: string, window: number | null): Promise<void> {
  const current = await windowOverrides();
  const next = { ...current };
  if (window === null) delete next[id]; else next[id] = window;
  await writeFile(`${overridesFile()}.next`, JSON.stringify(next));
  await rename(`${overridesFile()}.next`, overridesFile());
}

const num = (meta: Map<string, Meta>, key: string): number => { const value = meta.get(key); return typeof value === 'number' ? value : 0; };

export function entryFromHeader(id: string, path: string, size: number, header: GgufHeader): CatalogEntry {
  const meta = header.metadata;
  const arch = String(meta.get('general.architecture') ?? '');
  const blocks = num(meta, `${arch}.block_count`);
  const scalarKv = num(meta, `${arch}.attention.head_count_kv`);
  const listed = meta.get(`${arch}.attention.head_count_kv`);
  const interval = num(meta, `${arch}.full_attention_interval`);
  const heads = Array.isArray(listed) ? listed.map(Number) : Array.from({ length: blocks }, (_, i) => (interval > 1 && (i + 1) % interval !== 0 ? 0 : scalarKv));
  const headCount = num(meta, `${arch}.attention.head_count`);
  const keyLength = num(meta, `${arch}.attention.key_length`) || (headCount ? num(meta, `${arch}.embedding_length`) / headCount : 0);
  const valueLength = num(meta, `${arch}.attention.value_length`) || keyLength;
  const attention = heads.filter((count) => count > 0);
  const tokens = meta.get('tokenizer.ggml.tokens');
  return {
    id, name: id, description: basename(path), license: '', license_url: 'https://huggingface.co/', license_open: false, repo: '', revision: NO_REVISION, quant: '',
    files: [{ path: basename(path), size_bytes: size, sha256: NO_SHA256 }], architecture: arch,
    native_window: num(meta, `${arch}.context_length`) || ladder(0)[0] || 1, full_layers: attention.length, swa_layers: 0, swa_window: 0,
    recurrent_layers: blocks - attention.length, per_layer_f16: Math.max(1, ...attention) * (keyLength + valueLength) * F16_BYTES,
    vocab: num(meta, `${arch}.vocab_size`) || (Array.isArray(tokens) ? tokens.length : 0), moe: num(meta, `${arch}.expert_count`) > 0,
    kv_q8: keyLength % Q8_BLOCK === 0 && valueLength % Q8_BLOCK === 0, lazy_bytes: header.lazyBytes, window_compute_bytes: 0, min_engine: '', quality: 0, decode_fraction: 1, recommend: false,
  };
}

export function liveBudget(capacity: Budget, facts: MachineFacts): Budget {
  const card = facts.gpus.find((gpu) => gpu.vendor === 'nvidia' && gpu.memory_bytes && gpu.free_bytes !== null);
  if (capacity.unified || !card?.memory_bytes || card.free_bytes === null) return capacity;
  const others = Math.max(0, card.memory_bytes - card.free_bytes);
  return { ...capacity, usable: Math.min(capacity.usable, Math.max(0, card.memory_bytes - others - LAUNCH_HEADROOM_BYTES)) };
}

function chooseWindow(entry: CatalogEntry, capacity: Budget, live: Budget, override: number | undefined): { window: number; spill: number; refused: boolean } {
  const planned = fitOf(entry, capacity);
  if (planned.verdict === 'none') return { window: planned.window, spill: 0, refused: true };
  const now = fitOf(entry, live);
  const narrowed = planned.spill === 0 && now.spill === 0 && now.window < planned.window ? now : planned;
  const grown = override && override > narrowed.window && override <= entry.native_window && needBytes(entry, capacity, override) <= capacity.usable + capacity.ram ? override : narrowed.window;
  return { window: grown, spill: Math.max(0, needBytes(entry, capacity, grown) - capacity.usable), refused: false };
}

export function presetKeys(entry: CatalogEntry, path: string, window: number, spill: number, budget: Budget): Record<string, string> {
  const cache = entry.kv_q8 ? 'q8_0' : 'f16';
  const keys: Record<string, string> = { model: path, 'ctx-size': String(window), 'batch-size': String(BATCH), 'ubatch-size': String(BATCH), 'cache-type-k': cache, 'cache-type-v': cache, 'flash-attn': 'on' };
  if (spill > 0 && !budget.unified && entry.moe) keys['override-tensor'] = MOE_SPILL;
  if (entry.lazy_bytes && budget.lazyReads) keys['lazy-mode'] = 'on';
  return keys;
}

async function looseModels(known: Set<string>): Promise<{ id: string; path: string }[]> {
  const names = await readdir(modelsDir()).catch(() => []);
  return names.filter((name) => name.endsWith('.gguf') && !known.has(name) && (!SPLIT_PART.test(name) || FIRST_PART.test(name)))
    .map((name) => ({ id: name.replace(SPLIT_PART, '').replace(/\.gguf$/, ''), path: join(modelsDir(), name) }));
}

export async function planModels(facts: MachineFacts): Promise<Planned[]> {
  const { budget } = budgetOf(facts);
  const live = liveBudget(budget, facts);
  const overrides = await windowOverrides();
  const downloaded = (await Promise.all(LOCAL_CATALOG.map(async (entry) => ((await isDownloaded(entry)) ? [entry] : [])))).flat();
  const known = new Set(LOCAL_CATALOG.flatMap((entry) => entry.files.map((file) => basename(file.path))));
  const loose = await Promise.all((await looseModels(known)).map(async ({ id, path }) => {
    const header = await readHeader(path).catch(() => null);
    return header ? [{ entry: entryFromHeader(id, path, header.tensorBytes, header), path }] : [];
  }));
  const all = [...downloaded.map((entry) => ({ entry, path: modelPath(entry.files[0] ?? { path: '', size_bytes: 0, sha256: '' }) })), ...loose.flat()];
  return all.map(({ entry, path }) => {
    const choice = chooseWindow(entry, budget, live, overrides[entry.id]);
    return { id: entry.id, path, window: choice.window, native: entry.native_window, spilled: choice.spill > 0, refused: choice.refused, keys: presetKeys(entry, path, choice.window, choice.spill, budget) };
  });
}

export function renderPresets(planned: Planned[]): string {
  return planned.map((one) => {
    const decision = `${DECISION}${JSON.stringify({ id: one.id, window: one.window, native: one.native, spilled: one.spilled, refused: one.refused })}\n`;
    if (one.refused) return decision;
    return `${decision}[${one.id}]\n${Object.entries(one.keys).map(([key, value]) => `${key} = ${value}`).join('\n')}\n`;
  }).join('\n');
}

const decisionShape = z.object({ id: z.string(), window: z.number(), native: z.number(), spilled: z.boolean(), refused: z.boolean() });
export async function readDecisions(): Promise<z.infer<typeof decisionShape>[]> {
  const text = await readFile(presetsFile(), 'utf8').catch(() => '');
  return text.split('\n').filter((line) => line.startsWith(DECISION)).flatMap((line) => { const one = readJson(line.slice(DECISION.length), decisionShape); return one ? [one] : []; });
}

export async function writePresets(planned: Planned[]): Promise<void> {
  await writeFile(`${presetsFile()}.next`, renderPresets(planned), { mode: 0o600 });
  await rename(`${presetsFile()}.next`, presetsFile());
}
