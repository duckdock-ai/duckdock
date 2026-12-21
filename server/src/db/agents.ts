import { asc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { agents, tasks, type Agent } from './schema/index.js';

export const listAgents = (): Agent[] => orm.select().from(agents).orderBy(asc(agents.created)).all();
export const agentNameTaken = (name: string, except: string | null = null): boolean => listAgents().some((one) => one.id !== except && one.name.trim().toLowerCase() === name.trim().toLowerCase());
export const getAgent = (id: string | null): Agent | undefined => (id ? orm.select().from(agents).where(eq(agents.id, id)).get() : undefined);
export function createAgent(a: Partial<Omit<Agent, 'id' | 'created'>> & { name: string }): Agent {
  const agent = orm.insert(agents).values({ ...a, id: newId(), created: Date.now() }).returning().get();
  announce({ type: 'state' });
  return agent;
}
export function updateAgent(id: string, f: Partial<Omit<Agent, 'id' | 'created'>>) {
  if (Object.keys(f).length) orm.update(agents).set(f).where(eq(agents.id, id)).run();
  announce({ type: 'state' });
}
export function deleteAgent(id: string) {
  orm.transaction((tx) => {
    tx.delete(agents).where(eq(agents.id, id)).run();
    tx.update(tasks).set({ agent_id: null }).where(eq(tasks.agent_id, id)).run();
  });
  announce({ type: 'state' });
}
