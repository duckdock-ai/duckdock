import { z } from 'zod';
import { clearStateNamespace, deleteStateEntry, stateEntries, stateEntry, writeStateEntry, type PluginStateRow, type StatePlace, type StateUse } from '../db.js';
import { readJson } from '../platform/stored.js';

export const MAX_STATE_VALUE_BYTES = 1_048_576;
export const MAX_STATE_ROWS = 10_000;
export const MAX_STATE_NAMESPACE_BYTES = 8_388_608;
const MAX_KEY_CHARS = 512;
const DEFAULT_NAMESPACE = 'default';
const NAMESPACE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export interface StateEntry { key: string; value: unknown; created: number; expires: number | null }
export interface PluginState {
  get(key: string): unknown;
  set(key: string, value: unknown, options?: { ttl_ms?: number }): void;
  delete(key: string): boolean;
  entries(): StateEntry[];
  clear(): void;
}

const keyShape = z.string().min(1).max(MAX_KEY_CHARS);
const optionsShape = z.object({ ttl_ms: z.number().int().positive().optional() }).optional();
const bytesOf = (text: string) => Buffer.byteLength(text, 'utf8');
const shown = (row: PluginStateRow): StateEntry => ({ key: row.key, value: readJson(row.value, z.unknown(), null), created: row.created, expires: row.expires });

function keyOf(given: unknown): string {
  const read = keyShape.safeParse(given);
  if (!read.success) throw new Error(`a state key is a text of 1 to ${MAX_KEY_CHARS} characters`);
  return read.data;
}

function encoded(value: unknown): string {
  const text = value === undefined ? undefined : JSON.stringify(value);
  if (typeof text !== 'string') throw new Error('a state value must be something JSON can hold; use delete to remove a key');
  if (bytesOf(text) > MAX_STATE_VALUE_BYTES) throw new Error(`a state value may hold at most ${MAX_STATE_VALUE_BYTES} bytes`);
  return text;
}

const admitting = (place: StatePlace, key: string, text: string) => (use: StateUse) => {
  if (use.rows + 1 > MAX_STATE_ROWS) throw new Error(`the state namespace "${place.namespace}" of "${place.plugin}" holds ${MAX_STATE_ROWS} keys at most`);
  if (use.bytes + bytesOf(key) + bytesOf(text) > MAX_STATE_NAMESPACE_BYTES) throw new Error(`the state namespace "${place.namespace}" of "${place.plugin}" holds ${MAX_STATE_NAMESPACE_BYTES} bytes at most`);
};

export function pluginState(plugin: string, namespace: unknown = DEFAULT_NAMESPACE): PluginState {
  if (typeof namespace !== 'string' || !NAMESPACE.test(namespace)) throw new Error('a state namespace is 1 to 64 lowercase letters, digits, dots, dashes and _');
  const place: StatePlace = { plugin, namespace };
  return {
    get: (key) => { const row = stateEntry(place, keyOf(key), Date.now()); return row ? shown(row).value : undefined; },
    set: (key, value, options) => {
      const checked = keyOf(key);
      const read = optionsShape.safeParse(options);
      if (!read.success) throw new Error('state options are { ttl_ms }: a whole number of milliseconds above 0');
      const text = encoded(value);
      const ttl = read.data?.ttl_ms;
      writeStateEntry(place, checked, text, ttl === undefined ? null : Date.now() + ttl, admitting(place, checked, text));
    },
    delete: (key) => deleteStateEntry(place, keyOf(key)),
    entries: () => stateEntries(place, Date.now()).map(shown),
    clear: () => clearStateNamespace(place),
  };
}
