import { asc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { serviceConnections, type ServiceConnection } from './schema/index.js';

export type { ServiceConnection } from './schema/index.js';
export const listServiceConnections = (): ServiceConnection[] => orm.select().from(serviceConnections).orderBy(asc(serviceConnections.created)).all();
export const getServiceConnection = (id: string): ServiceConnection | undefined => orm.select().from(serviceConnections).where(eq(serviceConnections.id, id)).get();
export function createServiceConnection(c: Pick<ServiceConnection, 'service' | 'name' | 'fields' | 'person_id'>): string {
  const id = newId();
  orm.insert(serviceConnections).values({ ...c, id, created: Date.now() }).run();
  announce({ type: 'state' });
  return id;
}
export function setServiceConnection(id: string, f: Partial<Omit<ServiceConnection, 'id' | 'created' | 'service'>>) {
  if (Object.keys(f).length) orm.update(serviceConnections).set(f).where(eq(serviceConnections.id, id)).run();
  announce({ type: 'state' });
}
export function deleteServiceConnection(id: string) {
  orm.delete(serviceConnections).where(eq(serviceConnections.id, id)).run();
  announce({ type: 'state' });
}
