import { basename, extname } from 'node:path';
import type { DocumentParser, DocumentPicture, ParsedDocument, Skipped, Where } from './documentShapes.shared.js';

export const PICTURE_FILES: Readonly<Record<string, string>> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
export const MAX_PICTURE_BYTES = 3_932_160;
const MIN_PICTURE_SIDE = 64;
const BYTE = 256;
const PNG_SIZE = { width: 16, height: 20 };
const GIF_SIZE = { width: 6, height: 8 };
const WEBP = { kind: 12, kindEnd: 16, lossy: 26, lossyHeight: 28, lossless: 21, extended: 24, extendedHeight: 27 };
const JPEG_MARKER = 0xff;
const JPEG_FRAMES = new Set(Buffer.from('c0c1c2c3c5c6c7c9cacbcdcecf', 'hex'));
const JPEG_FRAME = { height: 5, width: 7 };
const JPEG_START = 2;
const FOURTEEN_BITS = 0x3fff;
const WEBP_LOSSLESS_SHIFT = 14;

export interface Size { width: number; height: number }
const u16be = (b: Uint8Array, at: number) => (b[at] ?? 0) * BYTE + (b[at + 1] ?? 0);
const u16le = (b: Uint8Array, at: number) => (b[at] ?? 0) + (b[at + 1] ?? 0) * BYTE;
const u24le = (b: Uint8Array, at: number) => u16le(b, at) + (b[at + 2] ?? 0) * BYTE * BYTE;
const u32be = (b: Uint8Array, at: number) => u16be(b, at) * BYTE * BYTE + u16be(b, at + 2);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

function jpegSize(b: Uint8Array): Size | null {
  let at = JPEG_START;
  while (at + JPEG_FRAME.width + 1 < b.length) {
    if (b[at] !== JPEG_MARKER) return null;
    const marker = b[at + 1] ?? 0;
    if (JPEG_FRAMES.has(marker)) return { height: u16be(b, at + JPEG_FRAME.height), width: u16be(b, at + JPEG_FRAME.width) };
    at += 2 + u16be(b, at + 2);
  }
  return null;
}
function webpSize(b: Uint8Array): Size | null {
  const kind = ascii(b, WEBP.kind, WEBP.kindEnd);
  if (kind === 'VP8 ') return { width: u16le(b, WEBP.lossy) & FOURTEEN_BITS, height: u16le(b, WEBP.lossyHeight) & FOURTEEN_BITS };
  if (kind === 'VP8L') { const bits = u32le(b, WEBP.lossless); return { width: (bits & FOURTEEN_BITS) + 1, height: ((bits >>> WEBP_LOSSLESS_SHIFT) & FOURTEEN_BITS) + 1 }; }
  if (kind === 'VP8X') return { width: u24le(b, WEBP.extended) + 1, height: u24le(b, WEBP.extendedHeight) + 1 };
  return null;
}
const u32le = (b: Uint8Array, at: number) => u16le(b, at) + u16le(b, at + 2) * BYTE * BYTE;

export function pictureSize(type: string, b: Uint8Array): Size | null {
  if (type === 'image/png') return { width: u32be(b, PNG_SIZE.width), height: u32be(b, PNG_SIZE.height) };
  if (type === 'image/gif') return { width: u16le(b, GIF_SIZE.width), height: u16le(b, GIF_SIZE.height) };
  if (type === 'image/jpeg') return jpegSize(b);
  return type === 'image/webp' ? webpSize(b) : null;
}

export function pictureLeftOut(type: string, bytes: Uint8Array): Skipped['why'] | null {
  if (!Object.values(PICTURE_FILES).includes(type)) return 'format';
  if (bytes.length > MAX_PICTURE_BYTES) return 'large';
  const size = pictureSize(type, bytes);
  return size && (size.width < MIN_PICTURE_SIDE || size.height < MIN_PICTURE_SIDE) ? 'small' : null;
}
export const typeOfPicture = (name: string): string => PICTURE_FILES[extname(name).toLowerCase()] ?? '';

export const fileWhere = (name: string): Where => ({ at: 'file', n: 0, name: basename(name) });
export function pictureOf(where: Where, type: string, bytes: Uint8Array, read: DocumentPicture['read'] = 'picture'): { picture: DocumentPicture } | { skipped: Skipped } {
  const why = pictureLeftOut(type, bytes);
  return why ? { skipped: { where, why } } : { picture: { where, read, type, bytes } };
}

async function pictureFile(bytes: Uint8Array, name: string): Promise<ParsedDocument> {
  const found = pictureOf({ at: 'document', n: 0, name: basename(name) }, typeOfPicture(name), bytes);
  if ('picture' in found) return { kind: 'markdown', text: '', pictures: [found.picture] };
  return found.skipped.why === 'large' ? { kind: 'unreadable', reason: 'too_large', detail: String(bytes.length) } : { kind: 'unreadable', reason: 'empty', detail: found.skipped.why };
}
export const pictureParser: DocumentParser = { id: 'picture', name: 'Pictures and screenshots', extensions: Object.keys(PICTURE_FILES), mimeTypes: Object.values(PICTURE_FILES), parse: pictureFile };
