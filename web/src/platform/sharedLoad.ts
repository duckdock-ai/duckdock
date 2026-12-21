import { useCallback, useEffect, useSyncExternalStore } from 'react';

export interface Loaded<T> { value: T | undefined; failed: string }
export type Listen = (event: string, run: () => void) => () => void;
export interface SharedLoad<T> {
  watch: (key: string, listener: () => void) => () => void;
  read: (key: string) => Loaded<T>;
  freshen: (key: string, signature: string) => void;
  reload: (key: string) => void;
}

interface Entry<T> { shown: Loaded<T>; signature: string | null; pending: boolean; again: boolean; listeners: Set<() => void> }

const NOTHING: Loaded<never> = { value: undefined, failed: '' };
const onWindow: Listen = (event, run) => { window.addEventListener(event, run); return () => window.removeEventListener(event, run); };
const failure = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function sharedLoad<T>(fetch: (key: string) => Promise<T>, refreshOn: readonly string[], listen: Listen = onWindow): SharedLoad<T> {
  const entries = new Map<string, Entry<T>>();
  let unlisten: (() => void)[] = [];
  const entry = (key: string): Entry<T> => {
    const known = entries.get(key);
    if (known) return known;
    const made: Entry<T> = { shown: NOTHING, signature: null, pending: false, again: false, listeners: new Set() };
    entries.set(key, made);
    return made;
  };
  const show = (one: Entry<T>, shown: Loaded<T>) => { one.shown = shown; one.listeners.forEach((listener) => listener()); };
  const load = (key: string) => {
    const one = entry(key);
    if (one.pending) { one.again = true; return; }
    one.pending = true;
    fetch(key)
      .then((value): Loaded<T> => ({ value, failed: '' }), (e: unknown): Loaded<T> => ({ value: one.shown.value, failed: failure(e) }))
      .then((shown) => {
        one.pending = false;
        if (one.again) { one.again = false; load(key); }
        show(one, shown);
      });
  };
  const watched = () => [...entries].filter(([, one]) => one.listeners.size > 0).map(([key]) => key);
  const reloadWatched = () => watched().forEach(load);
  const watch = (key: string, listener: () => void) => {
    if (!watched().length) unlisten = refreshOn.map((event) => listen(event, reloadWatched));
    entry(key).listeners.add(listener);
    return () => {
      const one = entry(key);
      one.listeners.delete(listener);
      if (!one.listeners.size) one.signature = null;
      if (!watched().length) { unlisten.forEach((stop) => stop()); unlisten = []; }
    };
  };
  const freshen = (key: string, signature: string) => {
    const one = entry(key);
    if (one.signature === signature) return;
    one.signature = signature;
    load(key);
  };
  return { watch, read: (key) => entries.get(key)?.shown ?? NOTHING, freshen, reload: load };
}

export function useShared<T>(shared: SharedLoad<T>, key: string | null, signature = ''): Loaded<T> {
  const watch = useCallback((listener: () => void) => (key === null ? () => undefined : shared.watch(key, listener)), [shared, key]);
  const shown = useSyncExternalStore(watch, () => (key === null ? NOTHING : shared.read(key)));
  useEffect(() => { if (key !== null) shared.freshen(key, signature); }, [shared, key, signature]);
  return shown;
}

export function useToldFailure(shown: Loaded<unknown>, notify: (message: string) => void) {
  useEffect(() => { if (shown.failed) notify(shown.failed); }, [shown, notify]);
}
