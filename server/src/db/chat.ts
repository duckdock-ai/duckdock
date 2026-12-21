import { z } from 'zod';
import { redacted } from '../platform/redact.js';
import { readJson } from '../platform/stored.js';
import { and, asc, count, desc, eq, gt, gte, inArray, isNull, like, lt, max, or, sql, type SQL } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { newId } from './core.js';
import { orm } from './connection.js';
import { chat, chatInputs, conversations, leadGoals, settings, type ChatRow, type Conversation } from './schema/index.js';
import { forgetBookkeeping, getSetting, keepsForItself, setBookkeeping } from './settings.js';

export type { ChatRole, Conversation } from './schema/index.js';
export type ChatMessage = ChatRow;
const TITLE_LENGTH = 60;
const SHOWN_LINES = 300;
const SPOKEN = inArray(chat.role, ['user', 'agent']);
const titleOf = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, TITLE_LENGTH);
const containsWord = (word: string): SQL => like(sql`LOWER(${chat.text})`, `%${word}%`);
export const personWrote = (conversationId: string): boolean => !!orm.select({ id: chat.id }).from(chat).where(and(eq(chat.conversation_id, conversationId), eq(chat.role, 'user'))).limit(1).get();
const hasLines = (conversationId: string): boolean => !!orm.select({ id: chat.id }).from(chat).where(eq(chat.conversation_id, conversationId)).limit(1).get();
const setConversation = (id: string, f: Partial<Conversation>) => { if (Object.keys(f).length) orm.update(conversations).set(f).where(eq(conversations.id, id)).run(); };

const CURRENT_PREFIX = 'chat_current:';
keepsForItself(CURRENT_PREFIX);
export const currentKey = (projectId: string, personId: string) => `${CURRENT_PREFIX}${projectId}:${personId}`;
export const getConversation = (id: string): Conversation | undefined => orm.select().from(conversations).where(eq(conversations.id, id)).get();
export const seesConversation = (conversation: Pick<Conversation, 'person_id' | 'shared'>, personId: string): boolean => conversation.person_id === personId || conversation.shared === 1;
const seenBy = (projectId: string, personId: string) => and(eq(conversations.project_id, projectId), or(eq(conversations.person_id, personId), eq(conversations.shared, 1)));
export const projectConversations = (projectId: string): Conversation[] => orm.select().from(conversations).where(eq(conversations.project_id, projectId)).all();
export function listConversations(projectId: string, personId: string, query = ''): (Conversation & { messages: number })[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const messages = sql<number>`(SELECT COUNT(*) FROM ${chat} WHERE ${chat.conversation_id} = ${conversations.id})`.mapWith(Number);
  const rows = orm.select({ conversation: conversations, messages }).from(conversations).where(seenBy(projectId, personId)).orderBy(desc(conversations.updated)).all().map((row) => ({ ...row.conversation, messages: row.messages }));
  if (!words.length) return rows;
  const said = (id: string, word: string) => !!orm.select({ id: chat.id }).from(chat).where(and(eq(chat.conversation_id, id), SPOKEN, containsWord(word))).limit(1).get();
  return rows.filter((c) => words.every((w) => c.title.toLowerCase().includes(w) || said(c.id, w)));
}
export function createConversation(projectId: string, personId: string, taskId: string | null = null): Conversation {
  const now = Date.now();
  return orm.insert(conversations).values({ id: newId(), project_id: projectId, person_id: personId, created: now, updated: now, task_id: taskId }).returning().get();
}
export const taskThreadOf = (taskId: string, personId: string): Conversation | undefined =>
  orm.select().from(conversations).where(and(eq(conversations.task_id, taskId), eq(conversations.person_id, personId))).orderBy(desc(conversations.updated)).limit(1).get();
export function openTaskThread(task: { id: string; project_id: string; title: string }, personId: string): Conversation {
  const found = taskThreadOf(task.id, personId);
  if (found) return found;
  const made = createConversation(task.project_id, personId, task.id);
  setConversation(made.id, { title: titleOf(task.title) });
  announce({ type: 'conversations', project_id: task.project_id });
  return getConversation(made.id) ?? made;
}
function adoptLooseLines(projectId: string, into: Conversation) {
  const loose = and(eq(chat.project_id, projectId), isNull(chat.conversation_id));
  const n = orm.select({ n: count() }).from(chat).where(loose).get()?.n ?? 0;
  if (!n) return;
  const first = orm.select({ text: chat.text }).from(chat).where(and(loose, eq(chat.role, 'user'))).orderBy(asc(chat.id)).limit(1).get()?.text ?? '';
  orm.update(chat).set({ conversation_id: into.id }).where(loose).run();
  setConversation(into.id, { title: into.title || titleOf(first), session_id: into.session_id ?? getSetting(`chat_session:${projectId}`) ?? null });
}
export function currentConversation(projectId: string, personId: string): Conversation {
  const found = openedConversation(projectId, personId) ?? createConversation(projectId, personId);
  if (getSetting(currentKey(projectId, personId)) === found.id) return found;
  adoptLooseLines(projectId, found);
  setBookkeeping(currentKey(projectId, personId), found.id);
  return getConversation(found.id) ?? found;
}
export function openedConversation(projectId: string, personId: string): Conversation | undefined {
  const open = getConversation(getSetting(currentKey(projectId, personId)) ?? '');
  if (open && open.project_id === projectId && seesConversation(open, personId)) return open;
  return orm.select().from(conversations).where(and(eq(conversations.project_id, projectId), eq(conversations.person_id, personId), eq(conversations.archived, 0), isNull(conversations.task_id))).orderBy(desc(conversations.updated)).limit(1).get();
}
export function openConversation(projectId: string, personId: string, id?: string): Conversation {
  const next = id ? getConversation(id) : createConversation(projectId, personId);
  if (!next || next.project_id !== projectId || !seesConversation(next, personId)) throw new Error('conversation not found');
  const left = getConversation(getSetting(currentKey(projectId, personId)) ?? '');
  if (left && left.id !== next.id && left.person_id === personId && !hasLines(left.id)) orm.delete(conversations).where(eq(conversations.id, left.id)).run();
  setBookkeeping(currentKey(projectId, personId), next.id);
  announce({ type: 'chat_cleared', project_id: projectId, person: personId });
  return next;
}
export function updateConversation(id: string, f: Partial<Pick<Conversation, 'title' | 'archived' | 'shared' | 'session_id' | 'session_runtime' | 'session_connection' | 'mode' | 'remembered' | 'rewound' | 'resume_at' | 'context' | 'ran_on'>>) {
  const c = getConversation(id);
  if (!c) return;
  setConversation(id, f);
  if (f.title !== undefined || f.archived !== undefined || f.shared !== undefined || f.mode !== undefined || f.context !== undefined) announce({ type: 'conversations', project_id: c.project_id });
}
export const saidSince = (c: Conversation): { messages: number; last: number } => orm.select({ messages: count(), last: sql<number>`COALESCE(${max(chat.id)}, 0)`.mapWith(Number) }).from(chat).where(and(eq(chat.conversation_id, c.id), eq(chat.role, 'user'), gt(chat.id, c.remembered))).get() ?? { messages: 0, last: 0 };
export const spokenSince = (c: Conversation): ChatMessage[] => orm.select().from(chat).where(and(eq(chat.conversation_id, c.id), inArray(chat.role, ['user', 'agent']), gt(chat.id, c.remembered))).orderBy(asc(chat.id)).all();
export function deleteConversation(id: string) {
  const c = getConversation(id);
  if (!c) return;
  orm.delete(conversations).where(eq(conversations.id, id)).run();
  dropCurrent(c);
  announce({ type: 'conversations', project_id: c.project_id });
}
function dropCurrent(c: Conversation) {
  const pointing = orm.select({ key: settings.key }).from(settings).where(and(like(settings.key, `${currentKey(c.project_id, '')}%`), eq(settings.value, c.id))).all();
  for (const { key } of pointing) {
    forgetBookkeeping(key);
    announce({ type: 'chat_cleared', project_id: c.project_id, person: key.slice(currentKey(c.project_id, '').length) });
  }
}
export function moveConversation(id: string, projectId: string): Conversation | undefined {
  const c = getConversation(id);
  if (!c || c.project_id === projectId) return c;
  orm.transaction((tx) => {
    tx.update(conversations).set({ project_id: projectId, session_id: null, resume_at: null, context: '', updated: Date.now() }).where(eq(conversations.id, id)).run();
    tx.update(chat).set({ project_id: projectId }).where(eq(chat.conversation_id, id)).run();
    tx.update(chatInputs).set({ project_id: projectId }).where(eq(chatInputs.conversation_id, id)).run();
    tx.update(leadGoals).set({ project_id: projectId }).where(eq(leadGoals.conversation_id, id)).run();
  });
  dropCurrent(c);
  announce({ type: 'conversations', project_id: c.project_id });
  announce({ type: 'conversations', project_id: projectId });
  return getConversation(id);
}
export function searchConversations(projectId: string, personId: string, query: string, limit = 12): { conversation_id: string | null; title: string; ts: number; role: string; text: string }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return orm.select({ conversation_id: chat.conversation_id, title: conversations.title, ts: chat.ts, role: chat.role, text: chat.text }).from(chat).innerJoin(conversations, eq(conversations.id, chat.conversation_id))
    .where(and(seenBy(projectId, personId), SPOKEN, ...words.map(containsWord))).orderBy(desc(chat.id)).limit(limit).all();
}
export interface ChatExtra { images?: string[]; conversationId: string; uuid?: string | undefined }
export function listChat(conversationId: string): ChatMessage[] {
  const open = getConversation(conversationId);
  if (!open) return [];
  const shown = and(eq(chat.conversation_id, open.id), open.rewound ? lt(chat.id, open.rewound) : undefined);
  return orm.select().from(chat).where(shown).orderBy(desc(chat.id)).limit(SHOWN_LINES).all().reverse();
}
const attachedNames = z.array(z.string());
export function conversationAttachments(conversationId: string): string[] {
  const open = getConversation(conversationId);
  if (!open) return [];
  const asked = and(eq(chat.conversation_id, open.id), eq(chat.role, 'user'), open.rewound ? lt(chat.id, open.rewound) : undefined);
  return orm.select({ images: chat.images }).from(chat).where(asked).all().flatMap((row) => readJson(row.images, attachedNames, []));
}
export function addChat(projectId: string, role: ChatMessage['role'], text: string, { images: imageNames = [], conversationId, uuid = undefined }: ChatExtra): ChatMessage {
  const ts = Date.now();
  const conversation = getConversation(conversationId);
  if (!conversation) throw new Error(`conversation ${conversationId} not found`);
  const message = orm.insert(chat).values({ project_id: projectId, ts, role, text: redacted(text), images: JSON.stringify(imageNames), conversation_id: conversation.id, uuid: uuid ?? null }).returning().get();
  const named = !conversation.title && role === 'user' && text.trim();
  setConversation(conversation.id, { updated: ts, title: named ? titleOf(text) : conversation.title });
  if (named) announce({ type: 'conversations', project_id: projectId });
  announce({ type: 'chat', message });
  return message;
}
export const lastTurnAt = (conversationId: string): number | null => orm.select({ ts: chat.ts }).from(chat).where(and(eq(chat.conversation_id, conversationId), eq(chat.role, 'summary'))).orderBy(desc(chat.id)).limit(1).get()?.ts ?? null;
export const chatLineIn = (conversationId: string, id: number): ChatMessage | undefined => orm.select().from(chat).where(and(eq(chat.conversation_id, conversationId), eq(chat.id, id))).get();
export const lineSaid = (conversationId: string, uuid: string): number | undefined => orm.select({ id: chat.id }).from(chat).where(and(eq(chat.conversation_id, conversationId), eq(chat.uuid, uuid))).get()?.id;
export const promptAfter = (conversationId: string, id: number): ChatMessage | undefined => orm.select().from(chat).where(and(eq(chat.conversation_id, conversationId), gt(chat.id, id), eq(chat.role, 'user'), sql`${chat.uuid} IS NOT NULL`)).orderBy(asc(chat.id)).limit(1).get();
export function settleRewind(conversationId: string) {
  const open = getConversation(conversationId);
  if (!open?.rewound) return;
  orm.delete(chat).where(and(eq(chat.conversation_id, open.id), gte(chat.id, open.rewound))).run();
  setConversation(open.id, open.resume_at ? { rewound: 0 } : { rewound: 0, session_id: null, context: '' });
}
export interface Branch { person: string; title: string; session_id: string | null; session_runtime: string; before: number | null; uuids: Map<string, string> }
export function branchConversation(from: Conversation, { person, title, session_id, session_runtime, before, uuids }: Branch): Conversation {
  const branch = createConversation(from.project_id, person);
  const lines = orm.select().from(chat).where(and(eq(chat.conversation_id, from.id), before === null ? undefined : lt(chat.id, before))).orderBy(asc(chat.id)).all();
  orm.transaction((tx) => {
    tx.update(conversations).set({ title, session_id, session_runtime, session_connection: session_id ? from.session_connection : '', mode: from.mode }).where(eq(conversations.id, branch.id)).run();
    for (const line of lines) tx.insert(chat).values({ project_id: line.project_id, ts: line.ts, role: line.role, text: line.text, images: line.images, outcome: line.outcome, conversation_id: branch.id, uuid: (line.uuid && uuids.get(line.uuid)) ?? null }).run();
  });
  announce({ type: 'conversations', project_id: from.project_id });
  return getConversation(branch.id) ?? branch;
}
const HISTORY_ROLES: ChatMessage['role'][] = ['user', 'agent', 'decision', 'knowledge'];
export function conversationLines(conversationId: string): ChatMessage[] {
  const c = getConversation(conversationId);
  return orm.select().from(chat).where(and(eq(chat.conversation_id, conversationId), inArray(chat.role, HISTORY_ROLES), c?.rewound ? lt(chat.id, c.rewound) : undefined)).orderBy(asc(chat.id)).all();
}
export const getChatMessage = (id: number): ChatMessage | undefined => orm.select().from(chat).where(eq(chat.id, id)).get();
export function setChatOutcome(id: number, outcome: string): ChatMessage | undefined {
  const message = orm.update(chat).set({ outcome }).where(eq(chat.id, id)).returning().get();
  if (message) announce({ type: 'chat_update', message });
  return message;
}
export const lastChatOf = (conversationId: string, role: ChatMessage['role']): ChatMessage | undefined => orm.select().from(chat).where(and(eq(chat.conversation_id, conversationId), eq(chat.role, role))).orderBy(desc(chat.id)).limit(1).get();
export function setChatText(id: number, text: string): ChatMessage | undefined {
  const message = orm.update(chat).set({ text: redacted(text) }).where(eq(chat.id, id)).returning().get();
  if (message) announce({ type: 'chat_update', message });
  return message;
}
export function clearChat(projectId: string, personId: string) {
  const open = currentConversation(projectId, personId);
  if (hasLines(open.id)) openConversation(projectId, personId);
  else announce({ type: 'chat_cleared', project_id: projectId, person: personId });
}
