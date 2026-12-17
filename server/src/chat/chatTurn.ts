import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { type PersonRef } from '../platform/command.js';
import { Looking } from './chatLooking.js';

export interface ChatImage { type: string; data: string }
export interface Turn { id?: string; uuid?: string; bare?: boolean; text: string; images: ChatImage[]; names?: string[]; sender?: PersonRef; looking?: Looking; asked?: boolean; trying?: string[]; after?: boolean; compact?: boolean; interrupted?: boolean; goal?: string }
const IMAGE_TYPES: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const TYPE_OF_EXTENSION = new Map(Object.entries(IMAGE_TYPES).map(([type, ext]) => [ext, type]));
const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 5_242_880;
export const chatImagesDir = () => { const dir = join(DUCKDOCK_HOME, 'chat-images'); mkdirSync(dir, { recursive: true }); return dir; };

export function saveImages(raw: unknown): { images: ChatImage[]; names: string[] } {
  const images: ChatImage[] = [];
  const names: string[] = [];
  for (const item of Array.isArray(raw) ? raw.slice(0, MAX_IMAGES) : []) {
    const ext = IMAGE_TYPES[String(item?.type)];
    const data = typeof item?.data === 'string' ? item.data : '';
    const bytes = Buffer.from(data, 'base64');
    if (!ext || !bytes.length || bytes.length > MAX_IMAGE_BYTES) continue;
    const name = `${randomUUID()}.${ext}`;
    writeFileSync(join(chatImagesDir(), name), bytes);
    images.push({ type: String(item.type), data });
    names.push(name);
  }
  return { images, names };
}

export function imagesNamed(names: string[]): ChatImage[] {
  return names.flatMap((name) => {
    const type = TYPE_OF_EXTENSION.get(name.split('.').at(-1) ?? '');
    const path = join(chatImagesDir(), name);
    return type && existsSync(path) ? [{ type, data: readFileSync(path).toString('base64') }] : [];
  });
}
