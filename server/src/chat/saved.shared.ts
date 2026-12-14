export const SAVED_BY = ['lead', 'review'] as const;
export type SavedBy = (typeof SAVED_BY)[number];
export interface SavedPage { id: string; title: string }
export interface Saved { by: SavedBy; pages: SavedPage[]; notes: string[]; tokens: number }

const isText = (x: unknown): x is string => typeof x === 'string';
const pageOf = (x: unknown): SavedPage[] => {
  if (typeof x !== 'object' || x === null) return [];
  const { id, title } = x as Record<string, unknown>;
  return isText(id) && isText(title) ? [{ id, title }] : [];
};

export function savedOf(text: string): Saved | undefined {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return undefined; }
  if (typeof raw !== 'object' || raw === null) return undefined;
  const { by, pages, notes, tokens } = raw as Record<string, unknown>;
  const who = SAVED_BY.find((x) => x === by);
  if (!who) return undefined;
  return { by: who, pages: Array.isArray(pages) ? pages.flatMap(pageOf) : [], notes: Array.isArray(notes) ? notes.filter(isText) : [], tokens: typeof tokens === 'number' ? tokens : 0 };
}
