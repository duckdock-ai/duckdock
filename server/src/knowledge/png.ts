import { deflateSync } from 'node:zlib';

export const MAX_PICTURE_SIDE = 1568;
const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const COLOUR = { 1: 0, 3: 2, 4: 6 } as const;
const BIT_DEPTH = 8;
const HEADER = { size: 13, height: 4, rest: 8 };
const CHUNK = { length: 0, type: 4, data: 8, overhead: 12 };

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + CHUNK.overhead);
  const view = new DataView(out.buffer);
  view.setUint32(CHUNK.length, data.length);
  out.set(new TextEncoder().encode(type), CHUNK.type);
  out.set(data, CHUNK.data);
  view.setUint32(CHUNK.data + data.length, Bun.hash.crc32(out.subarray(CHUNK.type, CHUNK.data + data.length)));
  return out;
}

export interface Bitmap { width: number; height: number; channels: keyof typeof COLOUR; data: Uint8Array }
export function pngOf(bitmap: Bitmap): Uint8Array {
  const { width, height, channels, data } = bitmap;
  const header = new Uint8Array(HEADER.size);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(HEADER.height, height);
  header.set([BIT_DEPTH, COLOUR[channels], 0, 0, 0], HEADER.rest);
  const row = width * channels;
  const raw = new Uint8Array((row + 1) * height);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * row, (y + 1) * row), y * (row + 1) + 1);
  return Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', new Uint8Array(deflateSync(raw))), chunk('IEND', new Uint8Array())]);
}

export function downscaled(bitmap: Bitmap, most = MAX_PICTURE_SIDE): Bitmap {
  const scale = Math.max(bitmap.width, bitmap.height) / most;
  if (scale <= 1) return bitmap;
  const width = Math.max(1, Math.floor(bitmap.width / scale));
  const height = Math.max(1, Math.floor(bitmap.height / scale));
  const { channels } = bitmap;
  const data = new Uint8Array(width * height * channels);
  for (let y = 0; y < height; y++) {
    const from = Math.floor(y * scale) * bitmap.width;
    for (let x = 0; x < width; x++) {
      const source = (from + Math.floor(x * scale)) * channels;
      data.set(bitmap.data.subarray(source, source + channels), (y * width + x) * channels);
    }
  }
  return { width, height, channels, data };
}
