import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DUCKDOCK_HOME } from './home.js';

const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MAX_BYTES = 5_242_880;
const MAX_SHOWN = 6;
const NAME = /^[\w-]+\.(png|jpg|webp|gif)$/;
const REFERENCE = /\/api\/files\/([\w-]+\.(?:png|jpg|webp|gif))/g;

export const filesDir = () => { const dir = join(DUCKDOCK_HOME, 'files'); mkdirSync(dir, { recursive: true }); return dir; };
export const fileType = (name: string) => (name.endsWith('.jpg') ? 'image/jpeg' : `image/${name.split('.').pop()}`);
export const isFileName = (name: string) => NAME.test(name);

export function saveFile(type: unknown, data: unknown): string {
  const ext = TYPES[String(type)];
  const bytes = Buffer.from(typeof data === 'string' ? data : '', 'base64');
  if (!ext) throw new Error('Only PNG, JPEG, WebP and GIF pictures can be attached.');
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('The picture is empty or larger than 5 MB.');
  const name = `${randomUUID()}.${ext}`;
  writeFileSync(join(filesDir(), name), bytes);
  return `/api/files/${name}`;
}

export interface Picture { type: string; data: string }
export function picturesIn(markdown: string): Picture[] {
  const names = [...new Set([...markdown.matchAll(REFERENCE)].flatMap((m) => (m[1] ? [m[1]] : [])))].slice(0, MAX_SHOWN);
  return names.filter((n) => existsSync(join(filesDir(), n))).map((n) => ({ type: fileType(n), data: readFileSync(join(filesDir(), n)).toString('base64') }));
}
