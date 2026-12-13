import { asc, eq, max } from 'drizzle-orm';
import { orm } from './connection.js';
import { agentSessionEntries, agentSessions, type AgentSession, type AgentSessionEntry } from './schema/index.js';

export type { AgentSession, AgentSessionEntry } from './schema/index.js';

export const createAgentSession = (session: Pick<AgentSession, 'id' | 'task_id' | 'system'>) => { orm.insert(agentSessions).values({ ...session, created: Date.now() }).run(); };
export const agentSessionOf = (id: string): AgentSession | undefined => orm.select().from(agentSessions).where(eq(agentSessions.id, id)).get();
export const agentSessionEntriesOf = (id: string): AgentSessionEntry[] => orm.select().from(agentSessionEntries).where(eq(agentSessionEntries.session_id, id)).orderBy(asc(agentSessionEntries.seq)).all();

export function appendAgentSessionEntry(id: string, entry: Pick<AgentSessionEntry, 'kind' | 'body'>) {
  orm.transaction((tx) => {
    const last = tx.select({ seq: max(agentSessionEntries.seq) }).from(agentSessionEntries).where(eq(agentSessionEntries.session_id, id)).get();
    tx.insert(agentSessionEntries).values({ session_id: id, seq: (last?.seq ?? 0) + 1, ...entry, created: Date.now() }).run();
  });
}

export function forkAgentSession(from: string, to: string): boolean {
  return orm.transaction((tx) => {
    const session = tx.select().from(agentSessions).where(eq(agentSessions.id, from)).get();
    if (!session) return false;
    const now = Date.now();
    tx.insert(agentSessions).values({ id: to, task_id: session.task_id, system: session.system, created: now }).run();
    const entries = tx.select().from(agentSessionEntries).where(eq(agentSessionEntries.session_id, from)).all();
    if (entries.length) tx.insert(agentSessionEntries).values(entries.map((e) => ({ ...e, session_id: to, created: now }))).run();
    return true;
  });
}

export const dropAgentSession = (id: string) => { orm.delete(agentSessions).where(eq(agentSessions.id, id)).run(); };
