import { asc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { triggers, type Trigger } from './schema/index.js';

export type { Trigger } from './schema/index.js';
const changed = () => announce({ type: 'state' });
export const listTriggers = (): Trigger[] => orm.select().from(triggers).orderBy(asc(triggers.created)).all();
export const getTrigger = (id: string): Trigger | undefined => orm.select().from(triggers).where(eq(triggers.id, id)).get();
type Described = Pick<Trigger, 'project_id' | 'name' | 'cron' | 'title' | 'description' | 'pipeline_id' | 'agent_id' | 'enabled' | 'connection' | 'event' | 'inputs'>;
const WATCHED = ['connection', 'event', 'inputs'] as const;
export function putTrigger(t: Described & { id?: string }): Trigger {
  const now = Date.now();
  const had = t.id ? getTrigger(t.id) : undefined;
  const { id, project_id, ...described } = t;
  const restart = had && WATCHED.some((key) => had[key] !== t[key]) ? { seen: null, last_polled: null, problem: '' } : {};
  const saved = had
    ? orm.update(triggers).set({ ...described, since: now, ...restart }).where(eq(triggers.id, had.id)).returning().get()
    : orm.insert(triggers).values({ ...described, project_id, id: id ?? newId(), since: now, created: now }).returning().get();
  if (!saved) throw new Error(`no trigger ${id ?? ''}`);
  changed();
  return saved;
}
type Noted = Partial<Pick<Trigger, 'last_fired' | 'last_task' | 'seen' | 'last_polled' | 'problem'>>;
export function noteTrigger(id: string, fields: Noted, tell = true) { if (Object.keys(fields).length) orm.update(triggers).set(fields).where(eq(triggers.id, id)).run(); if (tell) changed(); }
export function deleteTrigger(id: string) { orm.delete(triggers).where(eq(triggers.id, id)).run(); changed(); }
