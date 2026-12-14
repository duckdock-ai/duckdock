import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const RESULT_CHARS = 16_000;
export const LARGE_RESULT_CHARS = 32_000;
export const XL_RESULT_CHARS = 64_000;
export const LARGE_WINDOW_TOKENS = 100_000;
export const XL_WINDOW_TOKENS = 200_000;
export const RESULT_SHARE_OF_WINDOW = 0.3;
export const CHARS_PER_TOKEN = 4;

export function resultChars(window: number | null): number {
  if (!window) return RESULT_CHARS;
  const tier = window >= XL_WINDOW_TOKENS ? XL_RESULT_CHARS : window >= LARGE_WINDOW_TOKENS ? LARGE_RESULT_CHARS : RESULT_CHARS;
  return Math.max(1, Math.min(tier, Math.floor(window * RESULT_SHARE_OF_WINDOW * CHARS_PER_TOKEN)));
}

export function capped(text: string, limit: number, scratch: string): string {
  if (text.length <= limit) return text;
  const file = join(scratch, `tool-${randomUUID()}.txt`);
  writeFileSync(file, text);
  const half = Math.floor(limit / 2);
  return `${text.slice(0, half)}\n\n… (the result was ${text.length} characters, too long to show whole; all of it is in ${file}: Read it in parts or Grep it) …\n\n${text.slice(-half)}`;
}
