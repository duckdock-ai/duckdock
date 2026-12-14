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
export const TURN_RESULT_CHARS = 64_000;
export const TURN_SHARE_OF_WINDOW = 0.5;
export const TURN_RESULT_FLOOR_CHARS = 2_000;

export function resultChars(window: number | null): number {
  if (!window) return RESULT_CHARS;
  const tier = window >= XL_WINDOW_TOKENS ? XL_RESULT_CHARS : window >= LARGE_WINDOW_TOKENS ? LARGE_RESULT_CHARS : RESULT_CHARS;
  return Math.max(1, Math.min(tier, Math.floor(window * RESULT_SHARE_OF_WINDOW * CHARS_PER_TOKEN)));
}

export function turnChars(window: number | null): number {
  if (!window) return TURN_RESULT_CHARS;
  return Math.max(TURN_RESULT_FLOOR_CHARS, Math.floor(window * TURN_SHARE_OF_WINDOW * CHARS_PER_TOKEN));
}

export interface TurnBudget { left: number }
export const turnBudget = (window: number | null): TurnBudget => ({ left: turnChars(window) });

const tooLong = (length: number, file: string) => `the result was ${length} characters, too long to show whole; all of it is in ${file}: Read it in parts or Grep it`;
const turnFull = (length: number, file: string) => `the results of this answer together passed what one answer may bring back, so this one (${length} characters) is cut; all of it is in ${file}: Read it in parts or Grep it, or make fewer calls at once`;

export function capped(text: string, limit: number, scratch: string, budget?: TurnBudget): string {
  const room = budget ? Math.min(limit, Math.max(TURN_RESULT_FLOOR_CHARS, budget.left)) : limit;
  const kept = text.length <= room ? text : cutTo(text, room, scratch, room < limit && text.length <= limit ? turnFull : tooLong);
  if (budget) budget.left -= kept.length;
  return kept;
}

function cutTo(text: string, room: number, scratch: string, why: (length: number, file: string) => string): string {
  const file = join(scratch, `tool-${randomUUID()}.txt`);
  writeFileSync(file, text);
  const half = Math.floor(room / 2);
  return `${text.slice(0, half)}\n\n… (${why(text.length, file)}) …\n\n${text.slice(-half)}`;
}
