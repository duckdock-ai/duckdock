import { JpegImage } from 'pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs';
import { pngOf, type Bitmap } from './png.js';
import { pngBitmap } from './pngRead.js';
import { pictureSize } from './pictureFiles.js';

export const MAX_SENT_PICTURE_BYTES = 5_242_880;
const PNG = 'image/png';
const JPEG = 'image/jpeg';
const RGB = 3;

export interface FittedPicture { type: string; bytes: Uint8Array; width: number; height: number; fitted: boolean }

function jpegBitmap(bytes: Uint8Array): Bitmap | null {
  try {
    const image = new JpegImage({});
    image.parse(bytes);
    const data = image.getData({ width: image.width, height: image.height, forceRGB: true, isSourcePDF: false });
    return { width: image.width, height: image.height, channels: RGB, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) };
  } catch { return null; }
}

function decoded(type: string, bytes: Uint8Array): Bitmap | null {
  try {
    if (type === PNG) return pngBitmap(bytes);
    return type === JPEG ? jpegBitmap(bytes) : null;
  } catch { return null; }
}

function averaged(source: Bitmap, box: { x0: number; x1: number; y0: number; y1: number }, sums: Float64Array): void {
  const { channels, width, data } = source;
  sums.fill(0);
  for (let y = box.y0; y < box.y1; y++) {
    for (let x = box.x0; x < box.x1; x++) {
      const at = (y * width + x) * channels;
      for (let c = 0; c < channels; c++) sums[c] = (sums[c] ?? 0) + (data[at + c] ?? 0);
    }
  }
  const count = (box.x1 - box.x0) * (box.y1 - box.y0);
  for (let c = 0; c < channels; c++) sums[c] = Math.round((sums[c] ?? 0) / count);
}

export function shrunk(source: Bitmap, edge: number): Bitmap {
  const scale = Math.max(source.width, source.height) / edge;
  if (scale <= 1) return source;
  const width = Math.max(1, Math.round(source.width / scale));
  const height = Math.max(1, Math.round(source.height / scale));
  const { channels } = source;
  const data = new Uint8Array(width * height * channels);
  const sums = new Float64Array(channels);
  const edgeOf = (n: number, most: number) => Math.min(most, Math.floor(n * scale));
  for (let y = 0; y < height; y++) {
    const y0 = edgeOf(y, source.height - 1);
    const y1 = Math.max(y0 + 1, edgeOf(y + 1, source.height));
    for (let x = 0; x < width; x++) {
      const x0 = edgeOf(x, source.width - 1);
      averaged(source, { x0, x1: Math.max(x0 + 1, edgeOf(x + 1, source.width)), y0, y1 }, sums);
      data.set(sums, (y * width + x) * channels);
    }
  }
  return { width, height, channels, data };
}

export function fitPicture(type: string, bytes: Uint8Array, edge: number): FittedPicture | null {
  const size = pictureSize(type, bytes);
  if (!size) return null;
  if (Math.max(size.width, size.height) <= edge && bytes.length <= MAX_SENT_PICTURE_BYTES) return { type, bytes, ...size, fitted: false };
  const bitmap = decoded(type, bytes);
  if (!bitmap) return null;
  const small = shrunk(bitmap, edge);
  const out = pngOf(small);
  return out.length <= MAX_SENT_PICTURE_BYTES ? { type: PNG, bytes: out, width: small.width, height: small.height, fitted: true } : null;
}
