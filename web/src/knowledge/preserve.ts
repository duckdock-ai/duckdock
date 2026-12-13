import { joinSections, splitSections, type Section } from '../../../server/src/knowledge/sections.shared';

export interface Baseline {
  original: string;
  rendered: string;
}

const key = (s: Section) => `${s.id}\n${s.heading}\n${s.body}`;

function dashBullets(text: string): string {
  let fenced = false;
  return text.split('\n').map((line) => {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    return fenced ? line : line.replace(/^(\s*)\* (?=\S)/, '$1- ');
  }).join('\n');
}

export function preserve(base: Baseline, renderedNow: string): string {
  if (renderedNow === base.rendered) return base.original;
  const original = splitSections(base.original);
  const rendered = splitSections(base.rendered);
  if (original.length !== rendered.length || original.some((s, i) => s.id !== rendered[i]?.id)) return dashBullets(renderedNow);
  const untouched = new Map(rendered.map((s, i) => [key(s), original[i]] as const));
  return joinSections(splitSections(renderedNow).map((s) => untouched.get(key(s)) ?? { ...s, body: dashBullets(s.body) }));
}
