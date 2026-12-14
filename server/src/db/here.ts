import { and, desc, eq, sql } from 'drizzle-orm';
import { newId } from './core.js';
import { orm } from './connection.js';
import { hereLines, hereSessions, type HereLine, type HereRole, type HereSession } from './schema/index.js';

export type { HereLine, HereMode, HereRole, HereSession } from './schema/index.js';
export { HERE_MODES } from './schema/index.js';

export type HereFields = Pick<HereSession, 'project_id' | 'folder' | 'agent_id' | 'runtime' | 'connection_id' | 'model' | 'mode'>;
export function createHereSession(fields: HereFields): HereSession {
  const now = Date.now();
  return orm.insert(hereSessions).values({ ...fields, id: newId(), created: now, updated: now }).returning().get();
}
export const getHereSession = (id: string): HereSession | undefined => orm.select().from(hereSessions).where(eq(hereSessions.id, id)).get();
export const lastHereSession = (folder: string): HereSession | undefined => orm.select().from(hereSessions).where(eq(hereSessions.folder, folder)).orderBy(desc(hereSessions.updated)).limit(1).get();
export function setHereSession(id: string, fields: Partial<Omit<HereSession, 'id'>>): void {
  if (Object.keys(fields).length) orm.update(hereSessions).set({ ...fields, updated: Date.now() }).where(eq(hereSessions.id, id)).run();
}
export interface HereSpent { tokens_in: number; tokens_out: number; cache_read: number; cache_write: number; weighted: number }
export function addHereSpend(id: string, spent: HereSpent): void {
  orm.update(hereSessions).set({
    tokens_in: sql`${hereSessions.tokens_in} + ${spent.tokens_in}`, tokens_out: sql`${hereSessions.tokens_out} + ${spent.tokens_out}`,
    cache_read: sql`${hereSessions.cache_read} + ${spent.cache_read}`, cache_write: sql`${hereSessions.cache_write} + ${spent.cache_write}`, weighted: sql`${hereSessions.weighted} + ${spent.weighted}`, updated: Date.now(),
  }).where(eq(hereSessions.id, id)).run();
}
export function addHereLine(sessionId: string, role: HereRole, text: string, detail = ''): HereLine {
  return orm.insert(hereLines).values({ session_id: sessionId, ts: Date.now(), role, text, detail }).returning().get();
}
export const setHereLine = (id: number, detail: string): void => { orm.update(hereLines).set({ detail }).where(eq(hereLines.id, id)).run(); };
export const hereLinesOf = (sessionId: string): HereLine[] => orm.select().from(hereLines).where(eq(hereLines.session_id, sessionId)).orderBy(hereLines.id).all();
export const hereLinesOfRole = (sessionId: string, role: HereRole): HereLine[] => orm.select().from(hereLines).where(and(eq(hereLines.session_id, sessionId), eq(hereLines.role, role))).orderBy(hereLines.id).all();
