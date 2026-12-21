import { open } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { z } from 'zod';
import ggmlTypes from './ggmlTypes.json' with { type: 'json' };

const MAGIC = 'GGUF';
const HEADER_READ_BYTES = 67_108_864;
const LAZY_MIN_BYTES = 4_294_967_296;
export const SPLIT_PART = /-(\d{5})-of-(\d{5})\.gguf$/;
const SPLIT_DIGITS = 5;
const SSM_CONV = /^blk\.(\d+)\.ssm_conv1d\.weight$/;
const LAZY_TENSORS: Record<string, string[]> = { qwen4exp: ['per_layer_token_embd.weight'], gemma4: ['per_layer_token_embd.weight'] };
const TYPE_SIZES = z.record(z.string(), z.object({ block_bytes: z.number().int().positive(), block_elements: z.number().int().positive() })).parse(ggmlTypes);
const VALUE = { u8: 0, i8: 1, u16: 2, i16: 3, u32: 4, i32: 5, f32: 6, bool: 7, string: 8, array: 9, u64: 10, i64: 11, f64: 12 } as const;
const WIDTH: Record<number, number> = { 0: 1, 1: 1, 2: 2, 3: 2, 4: 4, 5: 4, 6: 4, 7: 1, 10: 8, 11: 8, 12: 8 };

export type Meta = string | number | boolean | Meta[];
export interface GgufHeader { metadata: Map<string, Meta>; tensorBytes: number; lazyBytes: number; recurrentBlocks: number }
export class GgufUnreadable extends Error {}

function readerOf(view: DataView) {
  const state = { at: 0 };
  const need = (bytes: number) => { if (state.at + bytes > view.byteLength) throw new GgufUnreadable('the model header is cut short'); };
  const u32 = () => { need(VALUE_WIDTH_U32); const v = view.getUint32(state.at, true); state.at += VALUE_WIDTH_U32; return v; };
  const u64 = () => { need(VALUE_WIDTH_U64); const v = Number(view.getBigUint64(state.at, true)); state.at += VALUE_WIDTH_U64; return v; };
  const text = () => { const length = u64(); need(length); const v = new TextDecoder().decode(new Uint8Array(view.buffer, view.byteOffset + state.at, length)); state.at += length; return v; };
  const reads: Record<number, (at: number) => number | boolean> = {
    0: (at) => view.getUint8(at), 1: (at) => view.getInt8(at), 2: (at) => view.getUint16(at, true), 3: (at) => view.getInt16(at, true), 4: (at) => view.getUint32(at, true), 5: (at) => view.getInt32(at, true),
    6: (at) => view.getFloat32(at, true), 7: (at) => view.getUint8(at) !== 0, 10: (at) => Number(view.getBigUint64(at, true)), 11: (at) => Number(view.getBigInt64(at, true)), 12: (at) => view.getFloat64(at, true),
  };
  const scalar = (type: number): number | boolean => {
    const width = WIDTH[type];
    const read = reads[type];
    if (width === undefined || !read) throw new GgufUnreadable(`unknown value type ${type}`);
    need(width);
    const value = read(state.at);
    state.at += width;
    return value;
  };
  const value = (type: number): Meta => {
    if (type === VALUE.string) return text();
    if (type !== VALUE.array) return scalar(type);
    const inner = u32();
    return Array.from({ length: u64() }, () => value(inner));
  };
  const skip = (bytes: number) => { need(bytes); state.at += bytes; };
  return { u32, u64, text, value, skip };
}
const VALUE_WIDTH_U32 = 4;
const VALUE_WIDTH_U64 = 8;
const MAGIC_BYTES = 4;
const OFFSET_BYTES = 8;

async function readPart(path: string): Promise<{ metadata: Map<string, Meta>; tensors: { name: string; bytes: number }[] }> {
  const handle = await open(path, 'r');
  try {
    const buffer = new Uint8Array(HEADER_READ_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEADER_READ_BYTES, 0);
    if (bytesRead < MAGIC_BYTES || new TextDecoder().decode(buffer.subarray(0, MAGIC_BYTES)) !== MAGIC) throw new GgufUnreadable(`${basename(path)} is not a GGUF model`);
    const reader = readerOf(new DataView(buffer.buffer, 0, bytesRead));
    reader.skip(MAGIC_BYTES);
    reader.u32();
    const tensorCount = reader.u64();
    const keyCount = reader.u64();
    const metadata = new Map<string, Meta>();
    for (let i = 0; i < keyCount; i += 1) { const key = reader.text(); metadata.set(key, reader.value(reader.u32())); }
    const tensors: { name: string; bytes: number }[] = [];
    for (let i = 0; i < tensorCount; i += 1) {
      const name = reader.text();
      const dims = reader.u32();
      let elements = 1;
      for (let d = 0; d < dims; d += 1) elements *= reader.u64();
      const size = TYPE_SIZES[String(reader.u32())];
      if (!size) throw new GgufUnreadable(`${basename(path)} holds a tensor type DuckDock does not know`);
      reader.skip(OFFSET_BYTES);
      tensors.push({ name, bytes: Math.floor(elements / size.block_elements) * size.block_bytes });
    }
    return { metadata, tensors };
  } finally { await handle.close(); }
}

export function splitParts(path: string): string[] {
  const match = SPLIT_PART.exec(basename(path));
  if (!match) return [path];
  const stem = basename(path).slice(0, match.index);
  const total = Number(match[2]);
  return Array.from({ length: total }, (_, i) => join(dirname(path), `${stem}-${String(i + 1).padStart(SPLIT_DIGITS, '0')}-of-${match[2]}.gguf`));
}

export async function readHeader(path: string): Promise<GgufHeader> {
  const [first, ...rest] = splitParts(path);
  const parts = await Promise.all([first ?? path, ...rest].map(readPart));
  const metadata = parts[0]?.metadata ?? new Map<string, Meta>();
  const tensors = parts.flatMap((part) => part.tensors);
  const architecture = String(metadata.get('general.architecture') ?? '');
  const lazy = new Set(LAZY_TENSORS[architecture] ?? []);
  return {
    metadata,
    tensorBytes: tensors.reduce((sum, t) => sum + t.bytes, 0),
    lazyBytes: tensors.filter((t) => lazy.has(t.name) && t.bytes > LAZY_MIN_BYTES).reduce((sum, t) => sum + t.bytes, 0),
    recurrentBlocks: new Set(tensors.flatMap((t) => { const m = SSM_CONV.exec(t.name); return m ? [m[1]] : []; })).size,
  };
}

