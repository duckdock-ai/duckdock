import { createHash } from 'node:crypto';
import { messageOf, unreadable, type DocumentPage, type DocumentParser, type DocumentPicture, type ParsedDocument, type Skipped, type Where } from './documentShapes.shared.js';
import { pictureOf } from './pictureFiles.js';
import { downscaled, pngOf, type Bitmap } from './png.js';

type Pdfjs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
type PdfPage = Awaited<ReturnType<Awaited<ReturnType<Pdfjs['getDocument']>['promise']>['getPage']>>;

const MIN_LETTERS_PER_PAGE = 20;
const MIN_PICTURE_SIDE = 100;
export const MAX_PICTURES_PER_DOCUMENT = 300;
const ENCRYPTED = 'PasswordException';
const BITS = 8;
const HIGH_BIT = 0x80;
const WHITE = 255;
const KIND_CHANNELS: Readonly<Record<number, Bitmap['channels']>> = { 1: 1, 2: 3, 3: 4 };
const ONE_BIT_KIND = 1;

const lineOf = (items: object[]) => items.map((item) => ('str' in item && typeof item.str === 'string' ? `${item.str}${'hasEOL' in item && item.hasEOL === true ? '\n' : ''}` : '')).join('');
const lettersIn = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;

interface Decoded { width: number; height: number; kind: number; data: Uint8Array }
function decodedOf(value: unknown): Decoded | null {
  if (!value || typeof value !== 'object') return null;
  const { width, height, kind, data } = value as Record<string, unknown>;
  return typeof width === 'number' && typeof height === 'number' && typeof kind === 'number' && (data instanceof Uint8Array || data instanceof Uint8ClampedArray) ? { width, height, kind, data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength) } : null;
}

function bitmapOf(image: Decoded): Bitmap | null {
  const channels = KIND_CHANNELS[image.kind];
  if (!channels) return null;
  if (image.kind !== ONE_BIT_KIND) return { width: image.width, height: image.height, channels, data: image.data };
  const row = Math.ceil(image.width / BITS);
  const data = new Uint8Array(image.width * image.height);
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) data[y * image.width + x] = ((image.data[y * row + Math.floor(x / BITS)] ?? 0) & (HIGH_BIT >> (x % BITS))) ? WHITE : 0;
  }
  return { width: image.width, height: image.height, channels, data };
}

const objectNamed = (page: PdfPage, name: string): Promise<unknown> => new Promise((resolve) => { (name.startsWith('g_') ? page.commonObjs : page.objs).get(name, resolve); });
async function imagesOf(pdfjs: Pdfjs, page: PdfPage): Promise<Decoded[]> {
  const ops = await page.getOperatorList();
  const named = new Set<number>([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintImageXObjectRepeat]);
  const found: Decoded[] = [];
  for (const [at, fn] of ops.fnArray.entries()) {
    const first: unknown = ops.argsArray[at]?.[0];
    const image = named.has(fn) && typeof first === 'string' ? decodedOf(await objectNamed(page, first)) : fn === pdfjs.OPS.paintInlineImageXObject ? decodedOf(first) : null;
    if (image && image.width >= MIN_PICTURE_SIDE && image.height >= MIN_PICTURE_SIDE) found.push(image);
  }
  return found;
}

interface Gathered { pictures: DocumentPicture[]; skipped: Skipped[]; seen: Set<string> }
function gather(images: Decoded[], where: Where, scan: boolean, into: Gathered): void {
  const ordered = scan ? [...images].sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 1) : images;
  for (const image of ordered) {
    const hash = createHash('sha1').update(image.data).digest('hex');
    if (into.seen.has(hash)) continue;
    into.seen.add(hash);
    if (into.pictures.length >= MAX_PICTURES_PER_DOCUMENT) { into.skipped.push({ where, why: 'limit' }); continue; }
    const bitmap = bitmapOf(image);
    if (!bitmap) { into.skipped.push({ where, why: 'format' }); continue; }
    const found = pictureOf(where, 'image/png', pngOf(downscaled(bitmap)), scan ? 'scan' : 'picture');
    if ('picture' in found) into.pictures.push(found.picture); else into.skipped.push(found.skipped);
  }
}

async function pdfPages(bytes: Uint8Array): Promise<ParsedDocument> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false, isOffscreenCanvasSupported: false, isImageDecoderSupported: false });
  try {
    const doc = await loading.promise;
    const pages: DocumentPage[] = [];
    const gathered: Gathered = { pictures: [], skipped: [], seen: new Set() };
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const text = lineOf((await page.getTextContent()).items).replace(/[ \t]+\n/g, '\n').trim();
      pages.push({ page: n, text });
      gather(await imagesOf(pdfjs, page), { at: 'page', n, name: '' }, lettersIn(text) < MIN_LETTERS_PER_PAGE, gathered);
    }
    const letters = pages.reduce((sum, p) => sum + lettersIn(p.text), 0);
    if (letters < MIN_LETTERS_PER_PAGE * pages.length && !gathered.pictures.some((p) => p.read === 'scan')) return unreadable('no_text', String(pages.length));
    return { kind: 'pages', pages, pictures: gathered.pictures, skipped: gathered.skipped };
  } catch (e) {
    return e instanceof Error && e.name === ENCRYPTED ? unreadable('encrypted') : unreadable('failed', messageOf(e));
  } finally {
    await loading.destroy();
  }
}
export const pdfParser: DocumentParser = { id: 'pdf', name: 'PDF', extensions: ['.pdf'], mimeTypes: ['application/pdf'], parse: pdfPages };
