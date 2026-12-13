import { and, asc, eq, gt, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { orm } from './connection.js';
import { pluginState, type PluginStateRow } from './schema/index.js';

export type { PluginStateRow } from './schema/index.js';
export interface StatePlace { plugin: string; namespace: string }
export interface StateUse { rows: number; bytes: number }

const inPlace = (place: StatePlace) => and(eq(pluginState.plugin_id, place.plugin), eq(pluginState.namespace, place.namespace));
const live = (now: number) => or(isNull(pluginState.expires), gt(pluginState.expires, now));

export const stateEntry = (place: StatePlace, key: string, now: number): PluginStateRow | undefined =>
  orm.select().from(pluginState).where(and(inPlace(place), eq(pluginState.key, key), live(now))).get();

export const stateEntries = (place: StatePlace, now: number): PluginStateRow[] =>
  orm.select().from(pluginState).where(and(inPlace(place), live(now))).orderBy(asc(pluginState.key)).all();

export function stateUseBesides(place: StatePlace, key: string): StateUse {
  const used = orm.select({ rows: sql<number>`COUNT(*)`.mapWith(Number), bytes: sql<number>`COALESCE(SUM(LENGTH(CAST(${pluginState.key} AS BLOB)) + LENGTH(CAST(${pluginState.value} AS BLOB))), 0)`.mapWith(Number) })
    .from(pluginState).where(and(inPlace(place), ne(pluginState.key, key))).get();
  return { rows: used?.rows ?? 0, bytes: used?.bytes ?? 0 };
}

export function writeStateEntry(place: StatePlace, key: string, value: string, expires: number | null, admit: (use: StateUse) => void): void {
  const now = Date.now();
  orm.transaction((tx) => {
    tx.delete(pluginState).where(and(inPlace(place), lte(pluginState.expires, now))).run();
    admit(stateUseBesides(place, key));
    tx.insert(pluginState).values({ plugin_id: place.plugin, namespace: place.namespace, key, value, created: now, expires })
      .onConflictDoUpdate({ target: [pluginState.plugin_id, pluginState.namespace, pluginState.key], set: { value, created: now, expires } }).run();
  });
}

export const deleteStateEntry = (place: StatePlace, key: string): boolean =>
  orm.delete(pluginState).where(and(inPlace(place), eq(pluginState.key, key))).run().changes > 0;

export const clearStateNamespace = (place: StatePlace) => { orm.delete(pluginState).where(inPlace(place)).run(); };
export const forgetPluginState = (plugin: string) => { orm.delete(pluginState).where(eq(pluginState.plugin_id, plugin)).run(); };
export const pluginsWithState = (): string[] => orm.selectDistinct({ id: pluginState.plugin_id }).from(pluginState).all().map((row) => row.id);
export const stateRowsOf = (plugin: string): number => orm.select({ n: sql<number>`COUNT(*)`.mapWith(Number) }).from(pluginState).where(eq(pluginState.plugin_id, plugin)).get()?.n ?? 0;
