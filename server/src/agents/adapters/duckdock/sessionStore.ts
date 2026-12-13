import { randomUUID } from 'node:crypto';
import type { Message } from './transcript.js';

export type Added =
  | { kind: 'message'; message: Message }
  | { kind: 'compaction'; messages: Message[]; before: number; after: number };
export type Entry = { kind: 'start'; system: string; taskId: string | null } | Added;

export interface SessionStore {
  create(taskId: string | null, system: string): string;
  append(sessionId: string, entry: Added): void;
  read(sessionId: string): Entry[] | null;
  fork(sessionId: string): string | null;
  drop(sessionId: string): void;
}

export function memoryStore(): SessionStore {
  const sessions = new Map<string, Entry[]>();
  return {
    create: (taskId, system) => {
      const id = randomUUID();
      sessions.set(id, [{ kind: 'start', system, taskId }]);
      return id;
    },
    append: (sessionId, entry) => { sessions.get(sessionId)?.push(entry); },
    read: (sessionId) => {
      const entries = sessions.get(sessionId);
      return entries ? [...entries] : null;
    },
    fork: (sessionId) => {
      const entries = sessions.get(sessionId);
      if (!entries) return null;
      const id = randomUUID();
      sessions.set(id, structuredClone(entries));
      return id;
    },
    drop: (sessionId) => { sessions.delete(sessionId); },
  };
}

export interface Opened { id: string; system: string; context: Message[] }

export function contextOf(entries: Entry[]): Message[] {
  const context: Message[] = [];
  for (const entry of entries) {
    if (entry.kind === 'message') context.push(entry.message);
    else if (entry.kind === 'compaction') context.splice(0, context.length, ...entry.messages);
  }
  return context;
}

export function openSession(store: SessionStore, wanted: { sessionId: string | null; fork: boolean; taskId: string | null; system: string }): Opened | null {
  if (!wanted.sessionId) {
    const id = store.create(wanted.taskId, wanted.system);
    return { id, system: wanted.system, context: [] };
  }
  const id = wanted.fork ? store.fork(wanted.sessionId) : wanted.sessionId;
  const entries = id ? store.read(id) : null;
  if (!id || !entries) return null;
  const start = entries.find((e) => e.kind === 'start');
  return { id, system: start?.kind === 'start' ? start.system : wanted.system, context: contextOf(entries) };
}
