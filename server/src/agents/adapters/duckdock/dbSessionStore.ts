import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { agentSessionEntriesOf, agentSessionOf, appendAgentSessionEntry, createAgentSession, dropAgentSession, forkAgentSession, type AgentSessionEntry } from '../../../db.js';
import { readJson } from '../../../platform/stored.js';
import type { Added, Entry, SessionStore } from './sessionStore.js';
import type { Message } from './transcript.js';

const picture = z.object({ type: z.string(), data: z.string() });
const part = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('image'), picture }),
  z.object({ type: z.literal('thinking'), text: z.string(), signature: z.string() }),
  z.object({ type: z.literal('reasoning'), id: z.string(), encrypted: z.string() }),
  z.object({ type: z.literal('tool_call'), id: z.string(), name: z.string(), input: z.record(z.string(), z.unknown()) }),
  z.object({ type: z.literal('tool_result'), id: z.string(), text: z.string(), isError: z.boolean(), pictures: z.array(picture) }),
]);
const message: z.ZodType<Message> = z.object({ role: z.enum(['user', 'assistant']), parts: z.array(part) });
const compaction = z.object({ messages: z.array(message), before: z.number(), after: z.number() });

function entryOf(row: AgentSessionEntry): Added[] {
  if (row.kind === 'message') {
    const read = readJson(row.body, message);
    return read ? [{ kind: 'message', message: read }] : [];
  }
  const read = readJson(row.body, compaction);
  return read ? [{ kind: 'compaction', ...read }] : [];
}

const bodyOf = (entry: Added): string => JSON.stringify(entry.kind === 'message' ? entry.message : { messages: entry.messages, before: entry.before, after: entry.after });

export const dbSessionStore: SessionStore = {
  create: (taskId, system) => {
    const id = randomUUID();
    createAgentSession({ id, task_id: taskId, system });
    return id;
  },
  append: (sessionId, entry) => { appendAgentSessionEntry(sessionId, { kind: entry.kind, body: bodyOf(entry) }); },
  read: (sessionId): Entry[] | null => {
    const session = agentSessionOf(sessionId);
    if (!session) return null;
    return [{ kind: 'start', system: session.system, taskId: session.task_id }, ...agentSessionEntriesOf(sessionId).flatMap(entryOf)];
  },
  fork: (sessionId) => {
    const id = randomUUID();
    return forkAgentSession(sessionId, id) ? id : null;
  },
  drop: (sessionId) => { dropAgentSession(sessionId); },
};
