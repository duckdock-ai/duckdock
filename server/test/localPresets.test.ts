import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOCAL_CATALOG } from '../src/local/catalog.js';
import { fitOf, WINDOW_FLOOR_TOKENS } from '../src/local/fit.js';
import { readHeader } from '../src/local/gguf.js';
import { entryFromHeader, presetKeys, renderPresets } from '../src/local/presets.js';

const roots: string[] = [];
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });
const scratch = () => { const root = mkdtempSync(join(tmpdir(), 'local-presets-')); roots.push(root); return root; };

const VALUE_U32 = 4;
const VALUE_STRING = 8;
const TYPE_F32 = 0;
const BLOCKS = 8;
const INTERVAL = 4;
const KV_HEADS = 2;
const HEAD_DIM = 256;
const CONTEXT = 1_048_576;
const TENSOR_ELEMENTS = 1_048_576;
const F32_BYTES = 4;
const GIB = 1_073_741_824;
const CARD_GIB = 24;

const text = (value: string) => { const bytes = new TextEncoder().encode(value); const out = Buffer.alloc(8 + bytes.length); out.writeBigUInt64LE(BigInt(bytes.length)); out.set(bytes, 8); return out; };
const u32 = (value: number) => { const out = Buffer.alloc(4); out.writeUInt32LE(value); return out; };
const u64 = (value: number) => { const out = Buffer.alloc(8); out.writeBigUInt64LE(BigInt(value)); return out; };

function gguf(path: string, metadata: Record<string, string | number>, tensors: [string, number][]) {
  const parts = [Buffer.from('GGUF'), u32(3), u64(tensors.length), u64(Object.keys(metadata).length)];
  for (const [key, value] of Object.entries(metadata)) parts.push(text(key), typeof value === 'string' ? Buffer.concat([u32(VALUE_STRING), text(value)]) : Buffer.concat([u32(VALUE_U32), u32(value)]));
  for (const [name, elements] of tensors) parts.push(text(name), u32(1), u64(elements), u32(TYPE_F32), u64(0));
  writeFileSync(path, Buffer.concat(parts));
}

const arch = 'qwen35';
const hybrid = { 'general.architecture': arch, [`${arch}.block_count`]: BLOCKS, [`${arch}.context_length`]: CONTEXT, [`${arch}.full_attention_interval`]: INTERVAL, [`${arch}.attention.head_count`]: KV_HEADS * INTERVAL, [`${arch}.attention.head_count_kv`]: KV_HEADS, [`${arch}.attention.key_length`]: HEAD_DIM, [`${arch}.attention.value_length`]: HEAD_DIM };

test('a model header gives its layers: every fourth block holds attention, the rest keep recurrent state', async () => {
  const path = join(scratch(), 'hybrid.gguf');
  gguf(path, hybrid, [['blk.0.attn_q.weight', TENSOR_ELEMENTS]]);
  const header = await readHeader(path);
  const entry = entryFromHeader('hybrid', path, header.tensorBytes, header);
  expect(header.tensorBytes).toBe(TENSOR_ELEMENTS * F32_BYTES);
  expect(entry).toMatchObject({ full_layers: BLOCKS / INTERVAL, recurrent_layers: BLOCKS - BLOCKS / INTERVAL, per_layer_f16: KV_HEADS * HEAD_DIM * 2 * 2, native_window: CONTEXT, kv_q8: true });
});

test('a split model is priced as the sum of its parts', async () => {
  const root = scratch();
  gguf(join(root, 'big-00001-of-00002.gguf'), hybrid, []);
  gguf(join(root, 'big-00002-of-00002.gguf'), { 'split.count': 2 }, [['blk.1.ffn_up.weight', TENSOR_ELEMENTS], ['blk.2.ffn_up.weight', TENSOR_ELEMENTS]]);
  expect((await readHeader(join(root, 'big-00001-of-00002.gguf'))).tensorBytes).toBe(2 * TENSOR_ELEMENTS * F32_BYTES);
});

test('a file that is not a model or is cut short is refused, not crashed on', async () => {
  const root = scratch();
  writeFileSync(join(root, 'notes.gguf'), 'hello');
  await expect(readHeader(join(root, 'notes.gguf'))).rejects.toThrow();
  const cut = join(root, 'cut.gguf');
  gguf(cut, hybrid, []);
  writeFileSync(cut, Buffer.from(Buffer.from('GGUF').toString() + '\u0003'));
  await expect(readHeader(cut)).rejects.toThrow();
});

test('the launch settings carry the window, the cache type and the model, and a refused model gets no section', () => {
  const entry = LOCAL_CATALOG[0];
  expect(entry).toBeDefined();
  if (!entry) return;
  const budget = { usable: CARD_GIB * GIB, ram: CARD_GIB * GIB, total: CARD_GIB * GIB, unified: false, processorEngine: false, lazyReads: true };
  const window = fitOf(entry, budget).window;
  const keys = presetKeys(entry, '/models/a.gguf', window, 0, budget);
  expect(keys).toMatchObject({ model: '/models/a.gguf', 'ctx-size': String(window), 'cache-type-k': 'q8_0', 'flash-attn': 'on' });
  const ini = renderPresets([{ id: 'kept', path: '/a', window, native: window, spilled: false, refused: false, keys }, { id: 'refused', path: '/b', window: WINDOW_FLOOR_TOKENS, native: WINDOW_FLOOR_TOKENS, spilled: false, refused: true, keys: {} }]);
  expect(ini).toContain('[kept]');
  expect(ini).not.toContain('[refused]');
  expect(ini).toContain('"id":"refused"');
});
