const SLUG_CHARS = 24;

export const wordOf = (name: string): string => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

export function freeSlug(name: string, taken: Set<string>, fallback: string): string {
  const base = wordOf(name).slice(0, SLUG_CHARS) || fallback;
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}
