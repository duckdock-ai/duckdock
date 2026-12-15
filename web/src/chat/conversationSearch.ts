export interface Found<T> { query: string; list: T[] }

const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);
export const searched = (query: string): string => wordsOf(query).join(' ');

export function conversationsFor<T extends { title: string }>(all: T[], found: Found<T> | null, query: string): T[] {
  const asked = searched(query);
  if (!asked) return all;
  if (found?.query === asked) return found.list;
  const words = wordsOf(asked);
  return all.filter((one) => words.every((word) => one.title.toLowerCase().includes(word)));
}
