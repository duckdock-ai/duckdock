import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DUCKDOCK_HOME } from './home.js';
import { m } from './i18n.js';

const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MIB = 1_048_576;
const MAX_PICTURE_MIB = 5;
const MAX_BYTES = MAX_PICTURE_MIB * MIB;
const MAX_SHOWN = 6;
const NAME = /^[\w-]+\.(png|jpg|webp|gif)$/;
const REFERENCE = /\/api\/files\/([\w-]+\.(?:png|jpg|webp|gif))/g;

export const filesDir = () => { const dir = join(DUCKDOCK_HOME, 'files'); mkdirSync(dir, { recursive: true }); return dir; };
export const fileType = (name: string) => (name.endsWith('.jpg') ? 'image/jpeg' : `image/${name.split('.').pop()}`);
export const isFileName = (name: string) => NAME.test(name);

export function saveFile(type: unknown, data: unknown): string {
  const ext = TYPES[String(type)];
  const bytes = Buffer.from(typeof data === 'string' ? data : '', 'base64');
  if (!ext) throw new Error(m().pictureType);
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error(m().pictureSize(MAX_PICTURE_MIB));
  const name = `${randomUUID()}.${ext}`;
  writeFileSync(join(filesDir(), name), bytes);
  return `/api/files/${name}`;
}

export interface Picture { type: string; data: string }
export function picturesIn(markdown: string): Picture[] {
  const names = [...new Set([...markdown.matchAll(REFERENCE)].flatMap((m) => (m[1] ? [m[1]] : [])))].slice(0, MAX_SHOWN);
  return names.filter((n) => existsSync(join(filesDir(), n))).map((n) => ({ type: fileType(n), data: readFileSync(join(filesDir(), n)).toString('base64') }));
}
