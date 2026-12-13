import { wordOf } from '../platform/slug.shared.js';
export interface Section {
  id: string;
  heading: string;
  body: string;
}

const GIST_CHARS = 160;

const slug = (heading: string) => wordOf(heading) || 'section';

export function splitSections(text: string): Section[] {
  const sections: Section[] = [];
  const seen = new Map<string, number>();
  let current: { heading: string; lines: string[] } = { heading: '', lines: [] };
  let fenced = false;
  const push = () => {
    const body = current.lines.join('\n').trim();
    if (!current.heading && !body) return;
    const base = current.heading ? slug(current.heading) : 'intro';
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    sections.push({ id: n === 1 ? base : `${base}-${n}`, heading: current.heading, body });
  };
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^##\s+(.+?)\s*$/.exec(line);
    if (heading) { push(); current = { heading: heading[1] ?? '', lines: [] }; } else current.lines.push(line);
  }
  push();
  return sections;
}

export const joinSections = (sections: Section[]) =>
  sections.map((s) => (s.heading ? `## ${s.heading}\n${s.body}`.trimEnd() : s.body)).filter(Boolean).join('\n\n');

export const gist = (s: Section) => (s.body.split('\n').find((l) => l.trim() && !/^\s*(```|~~~|\|)/.test(l)) ?? '').trim().slice(0, GIST_CHARS);

export function mergeSections(base: string, mine: string, theirs: string): string | null {
  if (theirs === base) return mine;
  if (mine === base) return theirs;
  const b = splitSections(base), m = splitSections(mine), t = splitSections(theirs);
  const ids = (list: Section[]) => list.map((s) => s.id).join('\n');
  if (ids(b) !== ids(m)) return null;
  const baseOf = new Map(b.map((s) => [s.id, s.body]));
  const mineOf = new Map(m.map((s) => [s.id, s.body]));
  const kept = new Set(t.map((s) => s.id));
  const merged: Section[] = [];
  for (const s of t) {
    const was = baseOf.get(s.id), my = mineOf.get(s.id);
    if (was === undefined || my === undefined || my === was) { merged.push(s); continue; }
    if (s.body !== was) return null;
    merged.push({ ...s, body: my });
  }
  for (const s of b) if (!kept.has(s.id) && mineOf.get(s.id) !== s.body) return null;
  return joinSections(merged);
}
