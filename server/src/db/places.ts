import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { CommandError } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { places, tasks, type PlaceRow } from './schema/index.js';
import { LOCAL_PLACE } from './schema/places.js';

export type { PlaceRow } from './schema/index.js';
const changed = () => announce({ type: 'state' });
const WORKING = ['ready', 'running', 'review'] as const;

export const listPlaces = (): PlaceRow[] => orm.select().from(places).orderBy(asc(places.created)).all();
export const getPlace = (id: string): PlaceRow | undefined => orm.select().from(places).where(eq(places.id, id)).get();
export function savePlace(p: Pick<PlaceRow, 'name' | 'kind' | 'settings' | 'lifetime' | 'idle_minutes'> & { id?: string | undefined }): PlaceRow {
  const now = Date.now();
  const id = p.id ?? newId();
  const fields = { name: p.name, kind: p.kind, settings: p.settings, lifetime: p.lifetime, idle_minutes: p.idle_minutes, updated: now };
  if (p.id && getPlace(p.id)) orm.update(places).set({ ...fields, state: 'unknown', detail: null, checked: null }).where(eq(places.id, id)).run();
  else orm.insert(places).values({ id, ...fields, created: now }).run();
  changed();
  return present(getPlace(id));
}
const present = (place: PlaceRow | undefined): PlaceRow => { if (!place) throw new Error('place not saved'); return place; };
export function notePlaceChecked(id: string, f: Pick<PlaceRow, 'state' | 'detail'>): void {
  orm.update(places).set({ ...f, checked: Date.now() }).where(eq(places.id, id)).run();
  changed();
}
export function deletePlace(id: string): void {
  orm.delete(places).where(eq(places.id, id)).run();
  changed();
}
export const tasksWorkingOn = (id: string): number => orm.select({ id: tasks.id }).from(tasks).where(and(eq(tasks.placed_on, id), inArray(tasks.status, [...WORKING]), isNull(tasks.archived))).all().length;

export function placeChoice(id: string | null | undefined): { place_id?: string | null } {
  if (id === undefined) return {};
  if (id === null || id === '' || id === LOCAL_PLACE) return { place_id: null };
  if (!getPlace(id)) throw new CommandError('invalid', m().placeMissing(id));
  return { place_id: id };
}
