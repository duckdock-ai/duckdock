import { asc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { environments, type Environment } from './schema/index.js';

export { type Environment, type EnvironmentState } from './schema/index.js';
const changed = () => announce({ type: 'state' });
export const listEnvironments = (): Environment[] => orm.select().from(environments).orderBy(asc(environments.created)).all();
export const getEnvironment = (id: string): Environment | undefined => orm.select().from(environments).where(eq(environments.id, id)).get();
type Described = Pick<Environment, 'project_id' | 'name' | 'dir' | 'refresh_command' | 'status_command' | 'stop_command' | 'url' | 'serves'>;
export function putEnvironment(e: Described & { id?: string }): Environment {
  const { id, project_id, ...described } = e;
  const saved = id
    ? orm.update(environments).set(described).where(eq(environments.id, id)).returning().get()
    : orm.insert(environments).values({ ...described, project_id, id: newId(), created: Date.now() }).returning().get();
  if (!saved) throw new Error(`no environment ${id ?? ''}`);
  changed();
  return saved;
}
export function noteEnvironment(id: string, fields: Partial<Pick<Environment, 'state' | 'revisions' | 'detail' | 'checked' | 'updated'>>, quiet = false) {
  if (Object.keys(fields).length) orm.update(environments).set(fields).where(eq(environments.id, id)).run();
  if (!quiet) changed();
}
export function deleteEnvironment(id: string) { orm.delete(environments).where(eq(environments.id, id)).run(); changed(); }
