import { extname } from 'node:path';

export const UNREADABLE = ['no_text', 'encrypted', 'failed', 'empty', 'too_large'] as const;
export type Unreadable = (typeof UNREADABLE)[number];
export interface DocumentPage { page: number; text: string }
export type ParsedDocument =
  | { kind: 'markdown'; text: string }
  | { kind: 'pages'; pages: DocumentPage[] }
  | { kind: 'unreadable'; reason: Unreadable; detail: string };
export interface DocumentParser {
  id: string;
  name: string;
  extensions: string[];
  mimeTypes: string[];
  parse(bytes: Uint8Array, name: string): Promise<ParsedDocument>;
}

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

const unreadable = (reason: Unreadable, detail = ''): ParsedDocument => ({ kind: 'unreadable', reason, detail });
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
export async function parseDocument(bytes: Uint8Array, name: string, mimeType = ''): Promise<ParsedDocument> {
  const parser = parserFor(name, mimeType);
  if (!parser) return unreadable('failed', `no reader for ${extname(name) || name}`);
  try {
    const parsed = await parser.parse(bytes, name);
    if (parsed.kind === 'markdown' && !parsed.text.trim()) return unreadable('empty');
    if (parsed.kind === 'pages' && !parsed.pages.some((p) => p.text.trim())) return unreadable('empty');
    return parsed;
  } catch (e) {
    return unreadable('failed', messageOf(e));
  }
}

registerDocumentParser({
  id: 'text',
  name: 'Markdown and plain text',
  extensions: ['.md', '.markdown', '.mdx', '.txt', '.rst', '.adoc'],
  mimeTypes: ['text/markdown', 'text/plain'],
  parse: async (bytes) => ({ kind: 'markdown', text: new TextDecoder().decode(bytes) }),
});

const MIN_LETTERS_PER_PAGE = 20;
const ENCRYPTED = 'PasswordException';
const lineOf = (items: object[]) => items.map((item) => ('str' in item && typeof item.str === 'string' ? `${item.str}${'hasEOL' in item && item.hasEOL === true ? '\n' : ''}` : '')).join('');
async function pdfPages(bytes: Uint8Array): Promise<ParsedDocument> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading = pdfjs.getDocument({ data: new Uint8Array(bytes), disableFontFace: true, useSystemFonts: false });
  try {
    const doc = await loading.promise;
    const pages: DocumentPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      pages.push({ page: n, text: lineOf(content.items).replace(/[ \t]+\n/g, '\n').trim() });
    }
    const letters = pages.reduce((sum, p) => sum + (p.text.match(/\p{L}/gu)?.length ?? 0), 0);
    if (letters < MIN_LETTERS_PER_PAGE * pages.length) return unreadable('no_text', String(pages.length));
    return { kind: 'pages', pages };
  } catch (e) {
    return e instanceof Error && e.name === ENCRYPTED ? unreadable('encrypted') : unreadable('failed', messageOf(e));
  } finally {
    await loading.destroy();
  }
}
registerDocumentParser({ id: 'pdf', name: 'PDF', extensions: ['.pdf'], mimeTypes: ['application/pdf'], parse: pdfPages });

const HEADING_SHIFT = 1;
const DEEPEST_HEADING = 6;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decoded = (text: string) => text.replace(/&(#\d+|[a-z]+);/gi, (whole, name: string) => (name.startsWith('#') ? String.fromCodePoint(Number(name.slice(1))) : ENTITIES[name.toLowerCase()] ?? whole));
const TOKEN = /<[^<>]*>?|[^<]+|</g;
const TAG = /^<\/?\s*([a-z0-9]+)/i;
const BREAK_TAGS = ['p', 'table', 'ul', 'ol', 'div'];
function tagText(tag: string): string {
  const name = TAG.exec(tag)?.[1]?.toLowerCase() ?? '';
  const closing = tag.startsWith('</');
  const level = /^h([1-6])$/.exec(name)?.[1];
  if (level) return closing ? '\n\n' : `\n\n${'#'.repeat(Math.min(DEEPEST_HEADING, Number(level) + HEADING_SHIFT))} `;
  if (BREAK_TAGS.includes(name)) return '\n\n';
  if (name === 'li' && !closing) return '\n- ';
  if (name === 'br' || (name === 'tr' && closing)) return '\n';
  if ((name === 'td' || name === 'th') && !closing) return ' | ';
  return '';
}
export function htmlToMarkdown(html: string): string {
  return (html.match(TOKEN) ?? []).map((token) => (token.startsWith('<') ? tagText(token) : decoded(token))).join('').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
async function docxText(bytes: Uint8Array): Promise<ParsedDocument> {
  const mammoth = await import('mammoth');
  const converted = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
  return { kind: 'markdown', text: htmlToMarkdown(converted.value) };
}
registerDocumentParser({ id: 'docx', name: 'Word (DOCX)', extensions: ['.docx'], mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], parse: docxText });
