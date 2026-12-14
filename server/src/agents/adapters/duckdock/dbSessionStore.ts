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
const compaction = z.object({ messages: z.array(message), before: z.number(), after: z.number(), stripped: z.number().int() });
const binding = z.object({ drop: z.boolean(), turn: z.number().int(), lost: z.array(z.object({ type: z.string(), reason: z.string(), key: z.string() })) });
const inputSchema = z.looseObject({ type: z.literal('object'), properties: z.record(z.string(), z.unknown()), required: z.array(z.string()).optional() });
const tools = z.object({ tools: z.array(z.object({ name: z.string(), description: z.string(), inputSchema })) });
const shell = z.object({ pid: z.number().int(), started: z.number(), live: z.boolean() });

function entryOf(row: AgentSessionEntry): Added[] {
  if (row.kind === 'message') {
    const read = readJson(row.body, message);
    return read ? [{ kind: 'message', message: read }] : [];
  }
  if (row.kind === 'shell') {
    const read = readJson(row.body, shell);
    return read ? [{ kind: 'shell', ...read }] : [];
  }
  if (row.kind === 'tools') {
    const read = readJson(row.body, tools);
    return read ? [{ kind: 'tools', ...read }] : [];
  }
  if (row.kind === 'binding') {
    const read = readJson(row.body, binding);
    return read ? [{ kind: 'binding', ...read }] : [];
  }
  const read = readJson(row.body, compaction);
  return read ? [{ kind: 'compaction', ...read }] : [];
}

function bodyOf(entry: Added): string {
  if (entry.kind === 'message') return JSON.stringify(entry.message);
  if (entry.kind === 'tools') return JSON.stringify({ tools: entry.tools });
  if (entry.kind === 'binding') return JSON.stringify({ drop: entry.drop, turn: entry.turn, lost: entry.lost });
  if (entry.kind === 'shell') return JSON.stringify({ pid: entry.pid, started: entry.started, live: entry.live });
  return JSON.stringify({ messages: entry.messages, before: entry.before, after: entry.after, stripped: entry.stripped });
}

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
