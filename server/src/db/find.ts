import { and, asc, desc, eq, exists, inArray, like, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { orm } from './connection.js';
import './core.js';
import { agents, chat, conversations, memory, pipelines, projects, tasks, type ChatRole } from './schema/index.js';

export const SHORTEST_ID_PREFIX = 4;
const ESCAPE = '\\';

export interface FoundTask { id: string; title: string; project_id: string; status: string; kind: string; archived: number | null; updated: number }
export interface FoundPage { id: string; title: string; project_id: string; kind: string; updated: number }
export interface FoundNamed { id: string; name: string }
export interface FoundConversation { id: string; title: string; project_id: string; project_name: string; archived: number; updated: number }

const SPOKEN_ROLES: ChatRole[] = ['user', 'agent'];

const escaped = (word: string) => word.replace(/[%_\\]/g, (c) => `${ESCAPE}${c}`);
const holds = (column: AnyColumn, word: string): SQL => sql`LOWER(${column}) LIKE ${`%${escaped(word)}%`} ESCAPE ${ESCAPE}`;
const startsWith = (column: AnyColumn, text: string): SQL => sql`CASE WHEN LOWER(${column}) LIKE ${`${escaped(text)}%`} ESCAPE ${ESCAPE} THEN 0 ELSE 1 END`;
const allOf = (column: AnyColumn, words: string[]): SQL | undefined => and(...words.map((word) => holds(column, word)));
const wordsOf = (query: string) => query.toLowerCase().split(/\s+/).filter(Boolean);

export function findTasks(query: string, limit: number): FoundTask[] {
  const words = wordsOf(query);
  const whole = words.join(' ');
  const byId = words.length === 1 && whole.length >= SHORTEST_ID_PREFIX ? like(tasks.id, `${escaped(whole)}%`) : undefined;
  const where = words.length ? or(allOf(tasks.title, words), byId) : undefined;
  return orm.select({ id: tasks.id, title: tasks.title, project_id: tasks.project_id, status: tasks.status, kind: tasks.kind, archived: tasks.archived, updated: tasks.updated })
    .from(tasks).where(where)
    .orderBy(...(byId ? [sql`CASE WHEN ${tasks.id} LIKE ${`${escaped(whole)}%`} THEN 0 ELSE 1 END`] : []), startsWith(tasks.title, whole), sql`${tasks.archived} IS NOT NULL`, desc(tasks.updated))
    .limit(limit).all();
}

export function findPages(query: string, limit: number): FoundPage[] {
  const words = wordsOf(query);
  const whole = words.join(' ');
  return orm.select({ id: memory.id, title: memory.title, project_id: memory.project_id, kind: memory.kind, updated: memory.updated })
    .from(memory).where(and(eq(memory.status, 'active'), allOf(memory.title, words)))
    .orderBy(startsWith(memory.title, whole), desc(memory.updated))
    .limit(limit).all();
}

export function findPipelines(query: string, limit: number): FoundNamed[] {
  const words = wordsOf(query);
  return orm.select({ id: pipelines.id, name: pipelines.name }).from(pipelines).where(allOf(pipelines.name, words)).orderBy(startsWith(pipelines.name, words.join(' ')), asc(pipelines.name)).limit(limit).all();
}

export function findAgents(query: string, limit: number): FoundNamed[] {
  const words = wordsOf(query);
  return orm.select({ id: agents.id, name: agents.name }).from(agents).where(allOf(agents.name, words)).orderBy(startsWith(agents.name, words.join(' ')), asc(agents.name)).limit(limit).all();
}

export function findConversations(query: string, personId: string, limit: number): FoundConversation[] {
  const words = wordsOf(query);
  if (!words.length) return [];
  const spoken = (word?: string) => exists(orm.select({ id: chat.id }).from(chat).where(and(eq(chat.conversation_id, conversations.id), inArray(chat.role, SPOKEN_ROLES), word === undefined ? undefined : holds(chat.text, word))));
  const seen = or(eq(conversations.person_id, personId), eq(conversations.shared, 1));
  return orm.select({ id: conversations.id, title: conversations.title, project_id: conversations.project_id, project_name: projects.name, archived: conversations.archived, updated: conversations.updated })
    .from(conversations).innerJoin(projects, eq(projects.id, conversations.project_id))
    .where(and(seen, spoken(), ...words.map((word) => or(holds(conversations.title, word), spoken(word)))))
    .orderBy(startsWith(conversations.title, words.join(' ')), asc(conversations.archived), desc(conversations.updated))
    .limit(limit).all();
}
