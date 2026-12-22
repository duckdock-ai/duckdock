import { and, asc, eq, gte, ne } from 'drizzle-orm';
import type { Way } from '../shapes/ways.shared.js';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { connections, runs, toolServers, type Connection, type ToolServer } from './schema/index.js';

export type { Connection, ToolServer } from './schema/index.js';
import { SUM_WEIGHTED } from './runs.js';
export type AuthMode = Way;
const SLUG_SUFFIX_CHARS = 4;
const changed = () => announce({ type: 'state', area: 'connections' });

export const listConnections = (): Connection[] => orm.select().from(connections).orderBy(asc(connections.created)).all();
export const getConnection = (id: string | null): Connection | undefined => (id ? orm.select().from(connections).where(eq(connections.id, id)).get() : undefined);
export function createConnection(c: Pick<Connection, 'name' | 'runtime'> & Partial<Pick<Connection, 'auth' | 'secret' | 'budget' | 'budget_period' | 'budget_since' | 'provider' | 'base_url' | 'models' | 'runs_here'>>): Connection {
  const made = orm.insert(connections).values({ ...c, id: newId(), created: Date.now() }).returning().get();
  changed();
  return made;
}
export function setConnection(id: string, f: Partial<Omit<Connection, 'id' | 'created'>>): Connection | undefined {
  if (Object.keys(f).length) orm.update(connections).set(f).where(eq(connections.id, id)).run();
  changed();
  return getConnection(id);
}
export function deleteConnection(id: string) {
  orm.delete(connections).where(eq(connections.id, id)).run();
  changed();
}
export const connectionSpentSince = (connectionId: string, since: number): number =>
  orm.select({ tokens: SUM_WEIGHTED }).from(runs).where(and(eq(runs.connection_id, connectionId), gte(runs.started, since))).get()?.tokens ?? 0;
export const connectionModels = (connectionId: string): string[] =>
  orm.selectDistinct({ model: runs.model }).from(runs).where(and(eq(runs.connection_id, connectionId), ne(runs.model, ''))).orderBy(asc(runs.model)).all().map((row) => row.model);

export const listToolServers = (): ToolServer[] => orm.select().from(toolServers).orderBy(asc(toolServers.created)).all();
export const getToolServer = (id: string): ToolServer | undefined => orm.select().from(toolServers).where(eq(toolServers.id, id)).get();
export function createToolServer(s: Pick<ToolServer, 'name' | 'kind' | 'target' | 'secrets'>): ToolServer {
  const id = newId();
  const base = s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tool';
  const slug = listToolServers().some((x) => x.slug === base) ? `${base}-${id.slice(0, SLUG_SUFFIX_CHARS)}` : base;
  const made = orm.insert(toolServers).values({ ...s, id, slug, created: Date.now() }).returning().get();
  changed();
  return made;
}
export function setToolServer(id: string, f: Partial<Omit<ToolServer, 'id' | 'created' | 'slug'>>): ToolServer | undefined {
  if (Object.keys(f).length) orm.update(toolServers).set(f).where(eq(toolServers.id, id)).run();
  changed();
  return getToolServer(id);
}
export function deleteToolServer(id: string) {
  orm.delete(toolServers).where(eq(toolServers.id, id)).run();
  changed();
}
