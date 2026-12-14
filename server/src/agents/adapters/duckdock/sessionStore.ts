import { randomUUID } from 'node:crypto';
import type { LostThought, Message, Part, ToolDecl } from './transcript.js';

export const INTERRUPTED_TOOL = 'This call was interrupted before its result was recorded, so its outcome is unknown: it may have run in full, in part or not at all. Check the current state before repeating it.';
export const RESTART_NOTE = 'Your previous run was interrupted (DuckDock stopped or restarted) while tools were running. Treat the results marked interrupted as unknown, not as failures, and verify what happened before repeating an action.';

export type Added =
  | { kind: 'message'; message: Message }
  | { kind: 'compaction'; messages: Message[]; before: number; after: number; stripped: number }
  | { kind: 'tools'; tools: ToolDecl[] }
  | { kind: 'binding'; drop: boolean; turn: number; lost: LostThought[] }
  | { kind: 'shell'; pid: number; started: number; live: boolean };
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

export interface Opened { id: string; system: string; context: Message[]; tools: ToolDecl[]; dropping: boolean; lost: Set<string> }

type ToolResult = Extract<Part, { type: 'tool_result' }>;
const interrupted = (id: string): ToolResult => ({ type: 'tool_result', id, text: INTERRUPTED_TOOL, isError: true, pictures: [] });
const callIds = (message: Message | undefined): string[] => (message?.role === 'assistant' ? message.parts.flatMap((p) => (p.type === 'tool_call' ? [p.id] : [])) : []);

function answered(calls: string[], next: Message | undefined): Message | null {
  const given = next?.role === 'user' ? next.parts : [];
  const results = new Map(given.flatMap((p) => (p.type === 'tool_result' && calls.includes(p.id) ? [[p.id, p] as const] : [])));
  const missing = calls.filter((id) => !results.has(id));
  const rest = given.filter((p) => p.type !== 'tool_result');
  const parts: Part[] = [...calls.map((id) => results.get(id) ?? interrupted(id)), ...(missing.length ? [{ type: 'text' as const, text: RESTART_NOTE }] : []), ...rest];
  return parts.length ? { role: 'user', parts } : null;
}

function settled(context: Message[]): Message[] {
  const out: Message[] = [];
  let at = 0;
  while (at < context.length) {
    const message = context[at];
    at += 1;
    if (!message) continue;
    const calls = callIds(message);
    const next = context[at];
    const reply = message.role === 'assistant' ? (calls.length ? answered(calls, next) : null) : answered([], message);
    if (message.role === 'assistant') out.push(message);
    if (reply) out.push(reply);
    if (calls.length && next?.role === 'user') at += 1;
  }
  return out;
}

function recorded(entries: Entry[]): Message[] {
  const context: Message[] = [];
  for (const entry of entries) {
    if (entry.kind === 'message') context.push(entry.message);
    else if (entry.kind === 'compaction') context.splice(0, context.length, ...entry.messages);
  }
  return context;
}

export const contextOf = (entries: Entry[]): Message[] => settled(recorded(entries));
const bindings = (entries: Entry[]) => entries.flatMap((e) => (e.kind === 'binding' ? [e] : []));
export const droppingThinking = (entries: Entry[]): boolean => bindings(entries).some((b) => b.drop);
export const lostThoughts = (entries: Entry[]): Set<string> => new Set(bindings(entries).flatMap((b) => b.lost.map((l) => l.key)));
export const declaredTools = (entries: Entry[]): ToolDecl[] => entries.flatMap((e) => (e.kind === 'tools' ? [e.tools] : [])).at(-1) ?? [];

function recovered(store: SessionStore, id: string, entries: Entry[]): Message[] {
  const calls = callIds(recorded(entries).at(-1));
  const reply = calls.length ? answered(calls, undefined) : null;
  if (!reply) return contextOf(entries);
  const entry: Added = { kind: 'message', message: reply };
  store.append(id, entry);
  return contextOf([...entries, entry]);
}

export function openSession(store: SessionStore, wanted: { sessionId: string | null; fork: boolean; taskId: string | null; system: string }): Opened | null {
  if (!wanted.sessionId) {
    const id = store.create(wanted.taskId, wanted.system);
    return { id, system: wanted.system, context: [], tools: [], dropping: false, lost: new Set() };
  }
  const id = wanted.fork ? store.fork(wanted.sessionId) : wanted.sessionId;
  const entries = id ? store.read(id) : null;
  if (!id || !entries) return null;
  const start = entries.find((e) => e.kind === 'start');
  return { id, system: start?.kind === 'start' ? start.system : wanted.system, context: recovered(store, id, entries), tools: declaredTools(entries), dropping: droppingThinking(entries), lost: lostThoughts(entries) };
}
