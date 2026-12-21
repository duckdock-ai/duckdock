import { inflateSync } from 'node:zlib';
import type { Bitmap } from './png.js';

const SIGNATURE_BYTES = 8;
const CHUNK_HEAD = 8;
const CHUNK_CRC = 4;
const BYTE = 256;
const TYPE_BYTES = 4;
const RGB = 3;
const RGBA = 4;
const BYTE_SHIFT = 3;
const FULL = 255;
const HIGH_DEPTH = 16;
const LOW_DEPTH = 8;
const KIND = { gray: 0, rgb: 2, palette: 3, grayAlpha: 4, rgba: 6 } as const;
const SAMPLES: Record<number, number> = { [KIND.gray]: 1, [KIND.rgb]: RGB, [KIND.palette]: 1, [KIND.grayAlpha]: 2, [KIND.rgba]: RGBA };
const FILTER = { none: 0, sub: 1, up: 2, average: 3, paeth: 4 } as const;
const HEADER = { width: 0, height: 4, depth: 8, kind: 9, interlace: 12 };

interface Header { width: number; height: number; depth: number; kind: number; samples: number }
interface Chunks { header: Header | null; palette: Uint8Array; alpha: Uint8Array; data: Uint8Array[] }

const u32 = (b: Uint8Array, at: number) => b.subarray(at, at + TYPE_BYTES).reduce((sum, byte) => sum * BYTE + byte, 0);
const ascii = (b: Uint8Array, at: number) => String.fromCharCode(...b.subarray(at, at + TYPE_BYTES));

function headerOf(data: Uint8Array): Header | null {
  const kind = data[HEADER.kind] ?? -1;
  const samples = SAMPLES[kind];
  if (!samples || data[HEADER.interlace] !== 0) return null;
  return { width: u32(data, HEADER.width), height: u32(data, HEADER.height), depth: data[HEADER.depth] ?? 0, kind, samples };
}

function chunksOf(bytes: Uint8Array): Chunks {
  const found: Chunks = { header: null, palette: new Uint8Array(), alpha: new Uint8Array(), data: [] };
  let at = SIGNATURE_BYTES;
  while (at + CHUNK_HEAD <= bytes.length) {
    const length = u32(bytes, at);
    const type = ascii(bytes, at + TYPE_BYTES);
    const data = bytes.subarray(at + CHUNK_HEAD, at + CHUNK_HEAD + length);
    if (type === 'IHDR') found.header = headerOf(data);
    if (type === 'PLTE') found.palette = data;
    if (type === 'tRNS') found.alpha = data;
    if (type === 'IDAT') found.data.push(data);
    if (type === 'IEND') break;
    at += CHUNK_HEAD + length + CHUNK_CRC;
  }
  return found;
}

function paeth(left: number, up: number, corner: number): number {
  const guess = left + up - corner;
  const toLeft = Math.abs(guess - left);
  const toUp = Math.abs(guess - up);
  const toCorner = Math.abs(guess - corner);
  if (toLeft <= toUp && toLeft <= toCorner) return left;
  return toUp <= toCorner ? up : corner;
}

function predicted(filter: number, left: number, up: number, corner: number): number {
  if (filter === FILTER.sub) return left;
  if (filter === FILTER.up) return up;
  if (filter === FILTER.average) return (left + up) >> 1;
  return filter === FILTER.paeth ? paeth(left, up, corner) : 0;
}

function unfiltered(raw: Uint8Array, rows: number, rowBytes: number, step: number): Uint8Array | null {
  const out = new Uint8Array(rows * rowBytes);
  for (let y = 0; y < rows; y++) {
    const filter = raw[y * (rowBytes + 1)] ?? -1;
    if (filter < FILTER.none || filter > FILTER.paeth) return null;
    const from = y * (rowBytes + 1) + 1;
    const row = y * rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const left = x >= step ? out[row + x - step] ?? 0 : 0;
      const up = y > 0 ? out[row - rowBytes + x] ?? 0 : 0;
      const corner = x >= step && y > 0 ? out[row - rowBytes + x - step] ?? 0 : 0;
      out[row + x] = ((raw[from + x] ?? 0) + predicted(filter, left, up, corner)) & FULL;
    }
  }
  return out;
}

function sampleAt(rows: Uint8Array, header: Header, rowBytes: number, y: number, index: number): number {
  if (header.depth === HIGH_DEPTH) return rows[y * rowBytes + index * 2] ?? 0;
  if (header.depth === LOW_DEPTH) return rows[y * rowBytes + index] ?? 0;
  const bit = index * header.depth;
  const byte = rows[y * rowBytes + (bit >> BYTE_SHIFT)] ?? 0;
  const value = (byte >> (LOW_DEPTH - header.depth - (bit & (LOW_DEPTH - 1)))) & ((1 << header.depth) - 1);
  return header.kind === KIND.palette ? value : Math.round((value * FULL) / ((1 << header.depth) - 1));
}

function channelsOf(header: Header, chunks: Chunks): Bitmap['channels'] {
  if (header.kind === KIND.gray) return 1;
  if (header.kind === KIND.rgb) return RGB;
  return header.kind === KIND.palette && !chunks.alpha.length ? RGB : RGBA;
}

function pixel(samples: number[], header: Header, chunks: Chunks): number[] {
  const [first = 0, second = FULL] = samples;
  if (header.kind === KIND.palette) {
    const rgb = [...chunks.palette.subarray(first * RGB, first * RGB + RGB)];
    return chunks.alpha.length ? [...rgb, chunks.alpha[first] ?? FULL] : rgb;
  }
  return header.kind === KIND.grayAlpha ? [first, first, first, second] : samples;
}

const AS_STORED: ReadonlySet<number> = new Set([KIND.gray, KIND.rgb, KIND.rgba]);
function bitmapOf(rows: Uint8Array, header: Header, chunks: Chunks): Bitmap {
  const channels = channelsOf(header, chunks);
  if (header.depth === LOW_DEPTH && AS_STORED.has(header.kind)) return { width: header.width, height: header.height, channels, data: rows };
  const rowBytes = Math.ceil((header.width * header.samples * header.depth) / LOW_DEPTH);
  const data = new Uint8Array(header.width * header.height * channels);
  const samples = new Array<number>(header.samples).fill(0);
  for (let y = 0; y < header.height; y++) {
    for (let x = 0; x < header.width; x++) {
      for (let s = 0; s < header.samples; s++) samples[s] = sampleAt(rows, header, rowBytes, y, x * header.samples + s);
      data.set(pixel(samples, header, chunks), (y * header.width + x) * channels);
    }
  }
  return { width: header.width, height: header.height, channels, data };
}

export function pngBitmap(bytes: Uint8Array): Bitmap | null {
  const chunks = chunksOf(bytes);
  const { header } = chunks;
  if (!header || !header.width || !header.height || !chunks.data.length) return null;
  const rowBytes = Math.ceil((header.width * header.samples * header.depth) / LOW_DEPTH);
  const step = Math.max(1, (header.samples * header.depth) / LOW_DEPTH);
  const raw = new Uint8Array(inflateSync(Buffer.concat(chunks.data)));
  if (raw.length < header.height * (rowBytes + 1)) return null;
  const rows = unfiltered(raw, header.height, rowBytes, step);
  return rows ? bitmapOf(rows, header, chunks) : null;
}
