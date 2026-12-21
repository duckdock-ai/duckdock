import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DUCKDOCK_HOME } from './home.js';
import { m } from './i18n.js';
import { FILES_ROUTE, pictureNamesIn } from './files.shared.js';

const TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const MIB = 1_048_576;
const MAX_PICTURE_MIB = 5;
const MAX_BYTES = MAX_PICTURE_MIB * MIB;
const NAME = /^[\w-]+\.(png|jpg|webp|gif)$/;

export const filesDir = () => { const dir = join(DUCKDOCK_HOME, 'files'); mkdirSync(dir, { recursive: true }); return dir; };
export const chatImagesDir = () => { const dir = join(DUCKDOCK_HOME, 'chat-images'); mkdirSync(dir, { recursive: true }); return dir; };
export const fileType = (name: string) => (name.endsWith('.jpg') ? 'image/jpeg' : `image/${name.split('.').pop()}`);
export const isFileName = (name: string) => NAME.test(name);

export function keepPicture(type: string, bytes: Uint8Array): string {
  const ext = TYPES[type];
  if (!ext) throw new Error(m().pictureType);
  if (!bytes.length || bytes.length > MAX_BYTES) throw new Error(m().pictureSize(MAX_PICTURE_MIB));
  const name = `${randomUUID()}.${ext}`;
  writeFileSync(join(filesDir(), name), bytes);
  return `${FILES_ROUTE}${name}`;
}

export const saveFile = (type: unknown, data: unknown): string => keepPicture(String(type), Buffer.from(typeof data === 'string' ? data : '', 'base64'));

export interface PictureFile { name: string; type: string; path: string }
export function pictureFilesIn(markdown: string): PictureFile[] {
  return pictureNamesIn(markdown).map((name) => ({ name, type: fileType(name), path: join(filesDir(), name) })).filter((file) => existsSync(file.path));
}
