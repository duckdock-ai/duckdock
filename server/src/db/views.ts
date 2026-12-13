import { asc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { views, type ViewRow } from './schema/index.js';

export type { ViewRow } from './schema/index.js';
export const listViews = (): ViewRow[] => orm.select().from(views).orderBy(asc(views.position)).all();
export const getView = (id: string): ViewRow | undefined => orm.select().from(views).where(eq(views.id, id)).get();
export function putView(v: { id?: string; project_id: string; collection: string; name: string; settings: string }): ViewRow {
  const now = Date.now();
  const saved = v.id
    ? orm.update(views).set({ name: v.name, settings: v.settings, updated: now }).where(eq(views.id, v.id)).returning().get()
    : orm.insert(views).values({ id: newId(), project_id: v.project_id, collection: v.collection, name: v.name, settings: v.settings, position: now, created: now, updated: now }).returning().get();
  if (!saved) throw new Error(`no view ${v.id ?? ''}`);
  announce({ type: 'state' });
  return saved;
}
export function deleteView(id: string) { orm.delete(views).where(eq(views.id, id)).run(); announce({ type: 'state' }); }
