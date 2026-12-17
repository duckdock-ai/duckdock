import { posix } from 'node:path';
import type { DocumentParser, DocumentPicture, ParsedDocument, Skipped } from './documentShapes.shared.js';
import { fileWhere, pictureOf, typeOfPicture } from './pictureFiles.js';
import { readZip, type Zip } from './zip.js';

const MEDIA = 'word/media/';

export function mediaPictures(zip: Zip, folder: string): { pictures: DocumentPicture[]; skipped: Skipped[] } {
  const pictures: DocumentPicture[] = [];
  const skipped: Skipped[] = [];
  for (const [name, read] of zip) {
    if (!name.startsWith(folder) || name.endsWith('/')) continue;
    const found = pictureOf(fileWhere(posix.basename(name)), typeOfPicture(name), read());
    if ('picture' in found) pictures.push(found.picture); else skipped.push(found.skipped);
  }
  return { pictures, skipped };
}

async function docxText(bytes: Uint8Array): Promise<ParsedDocument> {
  const mammoth = await import('mammoth');
  const extracted = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
  return { kind: 'markdown', text: extracted.value.replace(/\n{3,}/g, '\n\n').trim(), ...mediaPictures(readZip(bytes), MEDIA) };
}
export const docxParser: DocumentParser = { id: 'docx', name: 'Word (DOCX)', extensions: ['.docx'], mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], parse: docxText };
