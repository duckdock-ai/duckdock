export interface Span { from: number; to: number }
export type Edited = { ok: true; text: string; first: Span; count: number } | { ok: false; reason: string };

const TYPOGRAPHY: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'", '“': '"', '”': '"', '„': '"',
  '–': '-', '—': '-', '−': '-', ' ': ' ', ' ': ' ', ' ': ' ',
};
const TYPOGRAPHIC = /[‘-„–—−   ]/g;
const plain = (text: string) => text.replace(TYPOGRAPHIC, (c) => TYPOGRAPHY[c] ?? c);

function spans(hay: string, needle: string): Span[] {
  const found: Span[] = [];
  if (!needle) return found;
  for (let at = hay.indexOf(needle); at !== -1; at = hay.indexOf(needle, at + needle.length)) found.push({ from: at, to: at + needle.length });
  return found;
}

const exact = (content: string, old: string) => spans(content, old);
const typographic = (content: string, old: string) => spans(plain(content), plain(old));

function trailing(content: string, old: string): Span[] {
  const lines = content.split('\n');
  const want = old.replace(/\n$/, '').split('\n').map((l) => l.trimEnd());
  const starts: number[] = [];
  lines.reduce((at, line) => { starts.push(at); return at + line.length + 1; }, 0);
  const found: Span[] = [];
  for (let i = 0; i + want.length <= lines.length; i += 1) {
    if (!want.every((w, k) => (lines[i + k] ?? '').trimEnd() === w)) continue;
    const last = i + want.length - 1;
    found.push({ from: starts[i] ?? 0, to: (starts[last] ?? 0) + (lines[last] ?? '').length });
    i = last;
  }
  return found;
}

const STRATEGIES = [exact, typographic, trailing];

export function applyEdit(content: string, old: string, next: string, all: boolean): Edited {
  for (const strategy of STRATEGIES) {
    const found = strategy(content, old);
    const first = found[0];
    if (!first) continue;
    if (found.length > 1 && !all) return { ok: false, reason: `old_string matches ${found.length} places. Add surrounding lines to make it unique, or set replace_all to change every one.` };
    const text = found.reduceRight((acc, s) => acc.slice(0, s.from) + next + acc.slice(s.to), content);
    return { ok: true, text, first: { from: first.from, to: first.from + next.length }, count: found.length };
  }
  return { ok: false, reason: 'old_string was not found in the file. Read the file again and copy the text exactly, with its indentation.' };
}
