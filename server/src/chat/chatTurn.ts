import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { Looking } from './chatLooking.js';
import { CommandError, type PersonRef } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { parseDocument, parserFor, textOnly, type ParsedDocument } from '../knowledge/documentParsers.js';
import { ATTACHED_SEP, MAX_ATTACHED, MAX_ATTACHED_BYTES, PICTURE_TYPES, isAttachedName, isPictureName, safeName, shownName } from './attached.shared.js';

export interface ChatImage { type: string; data: string }
export interface ChatAttached extends ChatImage { name: string }
export interface Turn { id?: string; uuid?: string; bare?: boolean; text: string; images: ChatImage[]; names?: string[]; sender?: PersonRef; looking?: Looking; asked?: boolean; trying?: string[]; after?: boolean; compact?: boolean; interrupted?: boolean; goal?: string }
const TYPE_OF_EXTENSION = new Map(Object.entries(PICTURE_TYPES).map(([type, ext]) => [ext, type]));
const TEXT_TYPE = 'text/plain';
const ATTACHED_TEXT_CHARS = 200_000;
const NUL = 0;
export const chatImagesDir = () => { const dir = join(DUCKDOCK_HOME, 'chat-images'); mkdirSync(dir, { recursive: true }); return dir; };

const textOf = (bytes: Buffer): string | null => {
  if (bytes.includes(NUL)) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return null; }
};

interface Kept { images: ChatImage[]; names: string[] }
function keepOne(item: unknown, kept: Kept) {
  const raw = item && typeof item === 'object' ? item as Record<string, unknown> : {};
  const type = String(raw.type ?? '');
  const data = typeof raw.data === 'string' ? raw.data : '';
  const bytes = Buffer.from(data, 'base64');
  const named = typeof raw.name === 'string' ? raw.name : '';
  if (!bytes.length) return;
  if (bytes.length > MAX_ATTACHED_BYTES) throw new CommandError('invalid', m().chatFileTooBig(named || type));
  const ext = PICTURE_TYPES[type];
  if (ext) {
    const name = `${randomUUID()}.${ext}`;
    writeFileSync(join(chatImagesDir(), name), bytes);
    kept.images.push({ type, data });
    kept.names.push(name);
    return;
  }
  if (textOf(bytes) === null) throw new CommandError('invalid', m().chatFileNotText(named || type));
  const name = `${randomUUID()}${ATTACHED_SEP}${safeName(named)}`;
  writeFileSync(join(chatImagesDir(), name), bytes);
  kept.names.push(name);
}

const asText = (parsed: Exclude<ParsedDocument, { kind: 'unreadable' }>): string => (parsed.kind === 'markdown' ? parsed.text : parsed.pages.map((one) => m().chatAttachedPage(one.page, one.text)).join('\n\n'));

async function readOne(item: unknown): Promise<unknown> {
  const raw = item && typeof item === 'object' ? item as Record<string, unknown> : {};
  const type = String(raw.type ?? '');
  const name = typeof raw.name === 'string' ? raw.name : '';
  if (PICTURE_TYPES[type] || typeof raw.data !== 'string' || !parserFor(name, type)) return item;
  const bytes = Buffer.from(raw.data, 'base64');
  if (bytes.length > MAX_ATTACHED_BYTES) throw new CommandError('invalid', m().chatFileTooBig(name));
  const parsed = textOnly(await parseDocument(bytes, name, type));
  if (parsed.kind === 'unreadable') throw new CommandError('invalid', m().chatFileUnreadable(name, parsed.detail || parsed.reason));
  return { type: TEXT_TYPE, name, data: Buffer.from(asText(parsed)).toString('base64') };
}

export const readAttached = async (raw: unknown): Promise<unknown> => (Array.isArray(raw) ? Promise.all(raw.slice(0, MAX_ATTACHED).map(readOne)) : raw);

export function saveImages(raw: unknown): Kept {
  const kept: Kept = { images: [], names: [] };
  for (const item of Array.isArray(raw) ? raw.slice(0, MAX_ATTACHED) : []) keepOne(item, kept);
  return kept;
}

const storedAt = (name: string) => { const path = join(chatImagesDir(), name); return isAttachedName(name) && existsSync(path) ? path : null; };

export function imagesNamed(names: string[]): ChatImage[] {
  return names.flatMap((name) => {
    const type = TYPE_OF_EXTENSION.get(name.split('.').at(-1) ?? '');
    const path = isPictureName(name) ? storedAt(name) : null;
    return type && path ? [{ type, data: readFileSync(path).toString('base64') }] : [];
  });
}

export function attachedNamed(names: string[]): ChatAttached[] {
  return names.flatMap((name) => {
    const path = storedAt(name);
    if (!path) return [];
    const type = isPictureName(name) ? TYPE_OF_EXTENSION.get(name.split('.').at(-1) ?? '') ?? TEXT_TYPE : TEXT_TYPE;
    return [{ type, data: readFileSync(path).toString('base64'), name: shownName(name) }];
  });
}

export function attachedText(names: string[] = []): string[] {
  return names.filter((name) => !isPictureName(name)).flatMap((name) => {
    const path = storedAt(name);
    const text = path ? textOf(readFileSync(path)) : null;
    if (text === null) return [];
    const cut = text.length > ATTACHED_TEXT_CHARS;
    return [m().chatAttachedFile(shownName(name), cut ? text.slice(0, ATTACHED_TEXT_CHARS) : text, cut ? ATTACHED_TEXT_CHARS : 0)];
  });
}
