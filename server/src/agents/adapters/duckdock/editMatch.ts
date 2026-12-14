export interface Shift { from: string; to: string }
export interface Span { from: number; to: number; shift?: Shift }
export type Edited = { ok: true; text: string; first: Span; count: number } | { ok: false; reason: string };

export const HINT_LINES = 12;
export const HINT_LINE_CHARS = 200;
export const APPLIED_MIN_CHARS = 20;

const TYPOGRAPHY: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", '“': '"', '”': '"', '„': '"',
  '–': '-', '—': '-', '−': '-', ' ': ' ', ' ': ' ', ' ': ' ',
};
const TYPOGRAPHIC = /[‘-„–—−   ]/g;
export const plain = (text: string): string => text.replace(TYPOGRAPHIC, (c) => TYPOGRAPHY[c] ?? c);

function spans(hay: string, needle: string): Span[] {
  const found: Span[] = [];
  if (!needle) return found;
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) found.push({ from: at, to: at + needle.length });
  return found;
}

const exact = (content: string, old: string) => spans(content, old);
const typographic = (content: string, old: string) => spans(plain(content), plain(old));

type Accept = (window: string[], want: string[]) => Shift | null;
const KEPT: Shift = { from: '', to: '' };

function lineSpans(content: string, old: string, accept: Accept): Span[] {
  const lines = content.split('\n');
  const endsLine = old.endsWith('\n');
  const want = (endsLine ? old.slice(0, -1) : old).split('\n');
  const starts: number[] = [];
  lines.reduce((at, line) => { starts.push(at); return at + line.length + 1; }, 0);
  const found: Span[] = [];
  for (let i = 0; i + want.length <= lines.length; i += 1) {
    const shift = accept(lines.slice(i, i + want.length), want);
    if (!shift) continue;
    const last = i + want.length - 1;
    const end = (starts[last] ?? 0) + (lines[last] ?? '').length;
    found.push({ from: starts[i] ?? 0, to: endsLine && end < content.length ? end + 1 : end, shift });
    i = last;
  }
  return found;
}

const sameBy = (key: (line: string) => string): Accept => (window, want) => (want.every((w, k) => key(window[k] ?? '') === key(w)) ? KEPT : null);

const blank = (line: string) => line.trim() === '';
const indentOf = (line: string) => /^[ \t]*/.exec(line)?.[0] ?? '';
function commonIndent(lines: string[]): string {
  const indents = lines.filter((line) => !blank(line)).map(indentOf);
  return indents.reduce((common, indent) => { let n = 0; while (n < common.length && common[n] === indent[n]) n += 1; return common.slice(0, n); }, indents[0] ?? '');
}
const dedented = (lines: string[], indent: string) => lines.map((line) => (blank(line) ? '' : line.slice(indent.length).trimEnd()));

const reindented: Accept = (window, want) => {
  const had = commonIndent(window);
  const given = commonIndent(want);
  if (had === given) return null;
  const left = dedented(window, had);
  return dedented(want, given).every((line, k) => line === left[k]) ? { from: given, to: had } : null;
};

const trailing = (content: string, old: string) => lineSpans(content, old, sameBy((line) => line.trimEnd()));
const indentation = (content: string, old: string) => lineSpans(content, old, reindented);
const trimmed = (content: string, old: string) => lineSpans(content, old, sameBy((line) => line.trim()));

const STRATEGIES = [exact, typographic, trailing, indentation, trimmed];

function shifted(next: string, shift: Shift | undefined): string {
  if (!shift || (shift.from === shift.to)) return next;
  return next.split('\n').map((line) => (blank(line) || !line.startsWith(shift.from) ? line : shift.to + line.slice(shift.from.length))).join('\n');
}

export function applyEdit(content: string, old: string, next: string, all: boolean): Edited {
  for (const strategy of STRATEGIES) {
    const found = strategy(content, old);
    const first = found[0];
    if (!first) continue;
    if (found.length > 1 && !all) return { ok: false, reason: `old_string matches ${found.length} places. Add surrounding lines to make it unique, or set replace_all to change every one.` };
    const text = found.reduceRight((acc, s) => acc.slice(0, s.from) + shifted(next, s.shift) + acc.slice(s.to), content);
    return { ok: true, text, first: { from: first.from, to: first.from + shifted(next, first.shift).length }, count: found.length };
  }
  const hint = missHint(content, old, next);
  return { ok: false, reason: `old_string was not found in the file. Copy the text exactly, with its indentation.${hint ? `\n\n${hint}` : ''}` };
}

const keyOf = (line: string) => plain(line).replace(/\s+/g, ' ').trim();
const meaningful = (line: string) => /[\p{L}\p{N}]/u.test(line);

function positionsOf(lines: string[]): Map<string, number[]> {
  const positions = new Map<string, number[]>();
  lines.forEach((line, index) => {
    const key = keyOf(line);
    if (meaningful(key)) positions.set(key, [...(positions.get(key) ?? []), index]);
  });
  return positions;
}

function closestStart(lines: string[], wanted: string[]): { start: number; votes: number; asked: number } {
  const positions = positionsOf(lines);
  const votes = new Map<number, number>();
  let asked = 0;
  wanted.forEach((line, offset) => {
    const key = keyOf(line);
    if (!meaningful(key)) return;
    asked += 1;
    for (const index of positions.get(key) ?? []) votes.set(index - offset, (votes.get(index - offset) ?? 0) + 1);
  });
  const [start, count] = [...votes].reduce((best, vote) => (vote[1] > best[1] ? vote : best), [0, 0]);
  return { start, votes: count, asked };
}

export function missHint(content: string, old: string, next: string): string {
  if (next.trim().length >= APPLIED_MIN_CHARS && keyOf(content).includes(keyOf(next))) return 'new_string is already in the file, so this change may already be made.';
  const lines = content.split('\n');
  const wanted = old.split('\n');
  const best = closestStart(lines, wanted);
  if (!best.votes || best.votes * 2 < best.asked) return '';
  const matched = wanted.flatMap((line, offset) => {
    const index = best.start + offset;
    return meaningful(keyOf(line)) && keyOf(lines[index] ?? '') === keyOf(line) ? [index] : [];
  });
  const from = matched[0] ?? best.start;
  const to = Math.min((matched.at(-1) ?? from) + 1, from + HINT_LINES);
  const shown = lines.slice(from, to).map((line, i) => `${from + i + 1}: ${line.length > HINT_LINE_CHARS ? `${line.slice(0, HINT_LINE_CHARS)}…` : line}`);
  return ['The closest lines in the file:', ...shown].join('\n');
}
