import { extname } from 'node:path';
import { docxParser } from './docxParser.js';
import { htmlParser } from './htmlParser.js';
import { pdfParser } from './pdfParser.js';
import { pictureParser } from './pictureFiles.js';
import { csvParser, sheetParser } from './sheetParsers.js';
import { slideParser } from './slideParser.js';
import { messageOf, PICTURE_MARK, unreadable, type DocumentParser, type DocumentPicture, type ParsedDocument, type ReadDocument, type Where } from './documentShapes.shared.js';

export * from './documentShapes.shared.js';

const parsers = new Map<string, DocumentParser>();
const EXTENSION = /^\.[a-z0-9]+$/;

export function registerDocumentParser(parser: DocumentParser): () => void {
  if (parsers.has(parser.id)) throw new Error(`a document parser "${parser.id}" is registered already`);
  for (const ext of parser.extensions) {
    if (!EXTENSION.test(ext)) throw new Error(`"${ext}" is not a file extension such as .pdf`);
    const taken = [...parsers.values()].find((p) => p.extensions.includes(ext));
    if (taken) throw new Error(`files ${ext} are read by "${taken.id}" already`);
  }
  parsers.set(parser.id, parser);
  return () => { parsers.delete(parser.id); };
}
export const documentParsers = (): DocumentParser[] => [...parsers.values()];
export const documentExtensions = (): string[] => documentParsers().flatMap((p) => p.extensions);
export function parserFor(name: string, mimeType = ''): DocumentParser | undefined {
  const ext = extname(name).toLowerCase();
  return documentParsers().find((p) => p.extensions.includes(ext) || (!!mimeType && p.mimeTypes.includes(mimeType)));
}

export const hasText = (parsed: ReadDocument) => (parsed.kind === 'markdown' ? !!parsed.text.replace(PICTURE_MARK, '').trim() : parsed.pages.some((p) => p.text.trim()));

export async function parseDocument(bytes: Uint8Array, name: string, mimeType = ''): Promise<ParsedDocument> {
  const parser = parserFor(name, mimeType);
  if (!parser) return unreadable('failed', `no reader for ${extname(name) || name}`);
  try {
    const parsed = await parser.parse(bytes, name);
    if (parsed.kind !== 'unreadable' && !hasText(parsed) && !parsed.pictures?.length) return unreadable('empty');
    return parsed;
  } catch (e) {
    return unreadable('failed', messageOf(e));
  }
}

const placeLabel = (where: Where): string => (where.at === 'page' ? `on page ${where.n}` : where.at === 'slide' ? `on slide ${where.n}` : where.name);
const pictureBlock = (picture: DocumentPicture, text: string) => (picture.read === 'scan' ? text : `Picture ${placeLabel(picture.where)}:\n${text}`);

export function placePictures(parsed: ReadDocument, readings: (string | null)[]): ReadDocument {
  const pictures = parsed.pictures ?? [];
  const blockOf = (index: number) => { const picture = pictures[index]; const text = readings[index]; return picture && text ? pictureBlock(picture, text) : ''; };
  if (parsed.kind === 'markdown') {
    const marked = new Set([...parsed.text.matchAll(PICTURE_MARK)].map((found) => Number(found[1])));
    const placed = parsed.text.replace(PICTURE_MARK, (_, index: string) => blockOf(Number(index)));
    const rest = pictures.flatMap((_, index) => (marked.has(index) ? [] : [blockOf(index)])).filter(Boolean);
    return { ...parsed, text: [placed.trim(), ...rest.map((block) => `## ${block.replace(/:\n/, '\n\n')}`)].filter(Boolean).join('\n\n') };
  }
  const pages = parsed.pages.map((page) => {
    const blocks = pictures.flatMap((picture, index) => (picture.where.at === 'page' && picture.where.n === page.page ? [blockOf(index)] : [])).filter(Boolean);
    return { ...page, text: [page.text, ...blocks].filter(Boolean).join('\n\n') };
  });
  return { ...parsed, pages };
}

export function textOnly(parsed: ParsedDocument): ParsedDocument {
  if (parsed.kind === 'unreadable') return parsed;
  const placed = placePictures(parsed, []);
  return hasText(placed) ? placed : unreadable('no_text');
}

const TEXT_PARSER: DocumentParser = {
  id: 'text',
  name: 'Markdown and plain text',
  extensions: ['.md', '.markdown', '.mdx', '.txt', '.rst', '.adoc'],
  mimeTypes: ['text/markdown', 'text/plain'],
  parse: async (bytes) => ({ kind: 'markdown', text: new TextDecoder().decode(bytes) }),
};
for (const parser of [TEXT_PARSER, pdfParser, docxParser, sheetParser, csvParser, slideParser, htmlParser, pictureParser]) registerDocumentParser(parser);
