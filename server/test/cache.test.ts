import { expect, test } from 'bun:test';
import { announce } from '../src/platform/bus.js';
import { cache, cacheStats } from '../src/platform/cache.js';
import { fakeClock } from './kit/clock.js';
import { nextTurn } from './kit/wait.js';

const SHORT_TTL_MS = 10;
const PAST_TTL_MS = 30;
const SMALL = 2;
const LONG_TTL_MS = 60_000;

const statsOf = (name: string) => cacheStats().find((one) => one.name === name);

test('a cache answers a fresh value, forgets it after its time to live and counts hits and misses', () => {
  const clock = fakeClock();
  const kept = cache<number>({ name: 'test.ttl', maxEntries: SMALL, ttlMs: SHORT_TTL_MS });
  expect(kept.get('a')).toBeUndefined();
  kept.set('a', 1);
  expect(kept.get('a')).toBe(1);
  clock.advance(PAST_TTL_MS);
  expect(kept.get('a')).toBeUndefined();
  expect(kept.last('a')).toBe(1);
  expect(statsOf('test.ttl')).toMatchObject({ hits: 1, misses: 2, size: 1, ttl_ms: SHORT_TTL_MS, max_entries: SMALL });
  clock.restore();
});

test('a cache holds at most its number of entries and lets the least recently used go first', () => {
  const kept = cache<string>({ name: 'test.size', maxEntries: SMALL });
  kept.set('a', 'A');
  kept.set('b', 'B');
  expect(kept.get('a')).toBe('A');
  kept.set('c', 'C');
  expect(kept.get('b')).toBeUndefined();
  expect(kept.get('a')).toBe('A');
  expect(kept.get('c')).toBe('C');
  expect(statsOf('test.size')).toMatchObject({ size: SMALL, evictions: 1 });
});

test('a load runs once for callers that ask together, and a value loaded before a drop is not kept', async () => {
  const kept = cache<number>({ name: 'test.load', maxEntries: SMALL, ttlMs: LONG_TTL_MS });
  let calls = 0;
  const loader = async () => { calls += 1; await nextTurn(); return calls; };
  const [one, two] = await Promise.all([kept.load('k', loader), kept.load('k', loader)]);
  expect([one, two, calls]).toEqual([1, 1, 1]);
  expect(await kept.load('k', loader)).toBe(1);
  expect(await kept.load('k', loader, { anew: true })).toBe(2);
  const late = kept.load('slow', loader);
  kept.forget('slow');
  await late;
  expect(kept.last('slow')).toBeUndefined();
  await expect(kept.load('broken', async () => { throw new Error('no answer'); })).rejects.toThrow('no answer');
  expect(kept.last('broken')).toBeUndefined();
  expect(statsOf('test.load')).toMatchObject({ loads: 4, hits: 1 });
});

test('a change announced on the bus drops what the cache names, and nothing else', () => {
  const kept = cache<string>({ name: 'test.events', maxEntries: SMALL, dropOn: (drop) => ({ state: (event) => { if (event.area === 'connections') drop(); }, task_deleted: (event) => drop(event.id) }) });
  kept.set('t1', 'one');
  kept.set('t2', 'two');
  announce({ type: 'task_deleted', id: 't1' });
  expect(kept.last('t1')).toBeUndefined();
  expect(kept.last('t2')).toBe('two');
  announce({ type: 'state', area: 'projects' });
  expect(kept.last('t2')).toBe('two');
  announce({ type: 'state', area: 'connections' });
  expect(kept.last('t2')).toBeUndefined();
  expect(statsOf('test.events')).toMatchObject({ dropped: 2, size: 0 });
});

test('cache names are unique and checked', () => {
  expect(() => cache({ name: 'test.ttl', maxEntries: 1 })).toThrow('exists');
  expect(() => cache({ name: 'Bad Name', maxEntries: 1 })).toThrow('name');
  expect(() => cache({ name: 'test.empty', maxEntries: 0 })).toThrow('one entry');
});
