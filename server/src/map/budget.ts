const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const ASCII_LAST = 127;
const CJK_UNITS = 8;
const ASCII_UNITS = 3;
const OTHER_UNITS = 6;
const UNITS_PER_TOKEN = 12;
const ELLIPSIS = '…';

export function estimateTokens(text: string): number {
  let units = 0;
  for (const character of text) units += CJK.test(character) ? CJK_UNITS : (character.codePointAt(0) ?? 0) <= ASCII_LAST ? ASCII_UNITS : OTHER_UNITS;
  return Math.ceil(units / UNITS_PER_TOKEN);
}

export function truncate(text: string, budget: number): string {
  if (estimateTokens(text) <= budget) return text;
  const characters = Array.from(text);
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (estimateTokens(characters.slice(0, middle).join('') + ELLIPSIS) <= budget) low = middle;
    else high = middle - 1;
  }
  return budget > 0 ? characters.slice(0, low).join('') + ELLIPSIS : '';
}

export interface Fitted<T> { kept: T[]; cut: number }

export function fitList<T>(items: T[], budget: number, sizeOf: (item: T) => number = (item) => estimateTokens(JSON.stringify(item))): Fitted<T> {
  const kept: T[] = [];
  let used = 0;
  for (const item of items) {
    const size = sizeOf(item);
    if (used + size > budget) break;
    kept.push(item);
    used += size;
  }
  return { kept, cut: items.length - kept.length };
}
