import { HOUR_MS, MINUTE_MS, SECOND_MS } from '../lib/units.js';

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
export const FRAME_MS = 80;
const THOUSAND = 1000;
const MILLION = 1_000_000;
const SEPARATOR = ' · ';
const ELLIPSIS = '…';
const TWO_DIGITS = 2;
const ESC = '\u001b';
const RESET = '\u001b[0m';

export interface Working {
  activity: string;
  elapsedMs: number;
  model: string;
  tokens: number;
  context: number | null;
  queued: number;
  mode?: string;
}
export interface StatusWords { tokens: (count: number, shown: string) => string; context: (percent: number) => string; queued: (count: number) => string; stop: string }
export interface StatusPaint { spinner: (text: string) => string; muted: (text: string) => string }

const pad = (n: number) => String(n).padStart(TWO_DIGITS, '0');
export function elapsed(ms: number): string {
  const seconds = Math.floor(ms / SECOND_MS);
  if (ms < MINUTE_MS) return `${seconds}s`;
  if (ms < HOUR_MS) return `${Math.floor(ms / MINUTE_MS)}m ${pad(seconds % (MINUTE_MS / SECOND_MS))}s`;
  return `${Math.floor(ms / HOUR_MS)}h ${pad(Math.floor((ms % HOUR_MS) / MINUTE_MS))}m`;
}

export function shortCount(n: number): string {
  if (n >= MILLION) return `${(n / MILLION).toFixed(1)}M`;
  if (n >= THOUSAND) return `${(n / THOUSAND).toFixed(1)}k`;
  return String(n);
}

export const spinnerAt = (ms: number) => SPINNER[Math.floor(ms / FRAME_MS) % SPINNER.length] ?? '';

const STYLE = new RegExp(`(${ESC}\\[[0-9;]*m)`);
export function cut(text: string, width: number): string {
  if (Bun.stringWidth(text) <= width) return text;
  if (width <= 0) return '';
  let kept = '';
  let used = 0;
  for (const piece of text.split(STYLE)) {
    if (piece.startsWith(ESC)) { kept += piece; continue; }
    for (const char of piece) {
      const wide = Bun.stringWidth(char);
      if (used + wide + 1 > width) return `${kept}${ELLIPSIS}${kept.includes(ESC) ? RESET : ''}`;
      kept += char;
      used += wide;
    }
  }
  return kept;
}

interface Part { text: string; keep: number }
export function statusLine(working: Working, words: StatusWords, width: number, paint: StatusPaint): string {
  const head = `${spinnerAt(working.elapsedMs)} ${working.activity}… ${elapsed(working.elapsedMs)}`;
  const parts: Part[] = [
    { text: working.model, keep: 3 },
    { text: working.tokens > 0 ? words.tokens(working.tokens, shortCount(working.tokens)) : '', keep: 2 },
    { text: working.context === null ? '' : words.context(working.context), keep: 1 },
    { text: working.queued > 0 ? words.queued(working.queued) : '', keep: 5 },
    { text: working.mode ?? '', keep: 6 },
    { text: words.stop, keep: 4 },
  ].filter((part) => part.text);
  const fits = (list: Part[]) => Bun.stringWidth([head, ...list.map((p) => p.text)].join(SEPARATOR)) <= width;
  let shown = parts;
  while (shown.length && !fits(shown)) {
    const least = Math.min(...shown.map((p) => p.keep));
    shown = shown.filter((p) => p.keep !== least);
  }
  const plain = [head, ...shown.map((p) => p.text)].join(SEPARATOR);
  if (Bun.stringWidth(plain) > width) return paint.spinner(cut(plain, width));
  const [spin = '', ...rest] = [...head];
  return `${paint.spinner(spin)}${rest.join('')}${shown.length ? paint.muted(`${SEPARATOR}${shown.map((p) => p.text).join(SEPARATOR)}`) : ''}`;
}
