import { useCallback, useState } from 'react';
import type { ChangedFile } from './codeApi';

const SEEN_KEY = 'duckdock.seen.';
const DRAFTS_KEY = 'duckdock.review.';

export interface Draft { id: string; path: string; from: number; to: number; before: boolean; text: string }
type Shape<T> = (value: unknown) => value is T;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isDraft = (value: unknown): value is Draft => isRecord(value) && typeof value.id === 'string' && typeof value.path === 'string' && typeof value.from === 'number' && typeof value.to === 'number' && typeof value.before === 'boolean' && typeof value.text === 'string';
const seenShape = (value: unknown): value is Record<string, string> => isRecord(value) && Object.values(value).every((stamp) => typeof stamp === 'string');
const draftsShape = (value: unknown): value is Draft[] => Array.isArray(value) && value.every(isDraft);

function stored<T>(key: string, shape: Shape<T>, empty: T): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return shape(value) ? value : empty;
  } catch { return empty; }
}

function useStored<T>(key: string, shape: Shape<T>, empty: T): [T, (next: (was: T) => T) => void] {
  const [held, setHeld] = useState<{ key: string; value: T }>(() => ({ key, value: stored(key, shape, empty) }));
  const value = held.key === key ? held.value : stored(key, shape, empty);
  const change = useCallback((next: (was: T) => T) => setHeld((was) => {
    const fresh = next(was.key === key ? was.value : stored(key, shape, empty));
    localStorage.setItem(key, JSON.stringify(fresh));
    return { key, value: fresh };
  }), [key, shape, empty]);
  return [value, change];
}

const NO_SEEN: Record<string, string> = {};
export function useSeen(scope: string) {
  const [seen, setSeen] = useStored(SEEN_KEY + scope, seenShape, NO_SEEN);
  const isSeen = (file: ChangedFile) => seen[file.path] === file.stamp;
  const toggle = (file: ChangedFile) => setSeen((was) => {
    const rest = Object.fromEntries(Object.entries(was).filter(([path]) => path !== file.path));
    return was[file.path] === file.stamp ? rest : { ...rest, [file.path]: file.stamp };
  });
  return { isSeen, toggle };
}

const NO_DRAFTS: Draft[] = [];
export function useDrafts(scope: string) {
  const [drafts, setDrafts] = useStored(DRAFTS_KEY + scope, draftsShape, NO_DRAFTS);
  const add = (draft: Omit<Draft, 'id'>) => setDrafts((was) => [...was, { ...draft, id: crypto.randomUUID() }]);
  const remove = (id: string) => setDrafts((was) => was.filter((draft) => draft.id !== id));
  const clear = () => setDrafts(() => []);
  return { drafts, add, remove, clear };
}
export type Drafts = ReturnType<typeof useDrafts>;
