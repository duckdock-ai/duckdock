import { onAnnounced } from './bus.js';

type Handlers = Parameters<typeof onAnnounced>[0];
export interface CacheSpec {
  name: string;
  maxEntries: number;
  ttlMs?: number;
  dropOn?: (drop: (key?: string) => void) => Handlers;
}
export interface Cache<V> {
  get(key: string): V | undefined;
  set(key: string, value: V): V;
  load(key: string, loader: () => Promise<V>, options?: { anew?: boolean }): Promise<V>;
  last(key: string): V | undefined;
  forget(key?: string): void;
}
export interface CacheStats { name: string; ttl_ms: number | null; max_entries: number; size: number; hits: number; misses: number; loads: number; evictions: number; dropped: number }

const NAME = /^[a-z][a-z0-9.-]{1,63}$/;
const registered = new Map<string, () => CacheStats>();

export const cacheStats = (): CacheStats[] => [...registered.values()].map((stats) => stats()).sort((a, b) => a.name.localeCompare(b.name));

export function cache<V>(spec: CacheSpec): Cache<V> {
  if (!NAME.test(spec.name)) throw new Error(`a cache name is 2 to 64 lowercase letters, digits, dots and dashes, not "${spec.name}"`);
  if (registered.has(spec.name)) throw new Error(`the cache "${spec.name}" exists already`);
  if (!Number.isInteger(spec.maxEntries) || spec.maxEntries < 1) throw new Error(`the cache "${spec.name}" must hold at least one entry`);
  const entries = new Map<string, { value: V; at: number }>();
  const loading = new Map<string, Promise<V>>();
  const counts = { hits: 0, misses: 0, loads: 0, evictions: 0, dropped: 0 };
  const fresh = (at: number) => spec.ttlMs === undefined || Date.now() - at < spec.ttlMs;

  const set = (key: string, value: V): V => {
    entries.delete(key);
    entries.set(key, { value, at: Date.now() });
    for (const oldest of entries.keys()) {
      if (entries.size <= spec.maxEntries) break;
      entries.delete(oldest);
      counts.evictions += 1;
    }
    return value;
  };
  const freshValue = (key: string): { value: V } | undefined => {
    const entry = entries.get(key);
    if (!entry || !fresh(entry.at)) return undefined;
    entries.delete(key);
    entries.set(key, entry);
    return { value: entry.value };
  };
  const counted = (key: string) => {
    const found = freshValue(key);
    if (found) counts.hits += 1; else counts.misses += 1;
    return found;
  };
  const forget = (key?: string) => {
    if (key === undefined) { counts.dropped += entries.size; entries.clear(); loading.clear(); return; }
    if (entries.delete(key)) counts.dropped += 1;
    loading.delete(key);
  };
  const started = (key: string, loader: () => Promise<V>): Promise<V> => {
    counts.loads += 1;
    const current = () => { const mine = loading.get(key) === pending; if (mine) loading.delete(key); return mine; };
    const pending: Promise<V> = loader().then((value) => { if (current()) set(key, value); return value; }, (e: unknown) => { current(); throw e; });
    loading.set(key, pending);
    return pending;
  };

  registered.set(spec.name, () => ({ name: spec.name, ttl_ms: spec.ttlMs ?? null, max_entries: spec.maxEntries, size: entries.size, ...counts }));
  if (spec.dropOn) onAnnounced(spec.dropOn(forget));
  return {
    get: (key) => counted(key)?.value,
    set,
    load: (key, loader, options) => {
      const found = options?.anew ? undefined : counted(key);
      if (options?.anew) counts.misses += 1;
      if (found) return Promise.resolve(found.value);
      return loading.get(key) ?? started(key, loader);
    },
    last: (key) => entries.get(key)?.value,
    forget,
  };
}
