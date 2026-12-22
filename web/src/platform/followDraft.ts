export interface Followed<T> { base: T; draft: T; incoming: T | null }
export type Same<T> = (a: T, b: T) => boolean;

export const followStart = <T>(stored: T): Followed<T> => ({ base: stored, draft: stored, incoming: null });

export function followStored<T>(was: Followed<T>, stored: T, same: Same<T>): Followed<T> {
  if (same(was.draft, stored)) return { base: stored, draft: was.draft, incoming: null };
  if (same(was.draft, was.base)) return followStart(stored);
  if (same(stored, was.base)) return { ...was, incoming: null };
  return { ...was, incoming: stored };
}

export function followEdit<T>(was: Followed<T>, draft: T, same: Same<T>): Followed<T> {
  if (was.incoming !== null && same(draft, was.incoming)) return { base: was.incoming, draft, incoming: null };
  return { ...was, draft };
}

export const followTake = <T>(was: Followed<T>): Followed<T> => (was.incoming === null ? was : followStart(was.incoming));

export const followDirty = <T>(was: Followed<T>, same: Same<T>): boolean => !same(was.draft, was.base);
