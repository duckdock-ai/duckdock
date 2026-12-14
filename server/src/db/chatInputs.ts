import { and, asc, count, eq, inArray, lt, max, min } from 'drizzle-orm';
import { orm } from './connection.js';
import { chatInputs, type ChatInputRow, type ChatInputStatus } from './schema/index.js';

export type { ChatInputRow, ChatInputStatus } from './schema/index.js';

export type InputAdmission = Pick<ChatInputRow, 'id' | 'project_id' | 'conversation_id' | 'request_id' | 'sender' | 'digest' | 'payload'>;
export type InputChange = Partial<Pick<ChatInputRow, 'status' | 'payload' | 'seq' | 'card'>>;

const ENDED: ChatInputStatus[] = ['done', 'dropped'];
const inProject = (projectId: string, status: ChatInputStatus) => and(eq(chatInputs.project_id, projectId), eq(chatInputs.status, status));

export const inputOf = (id: string): ChatInputRow | undefined => orm.select().from(chatInputs).where(eq(chatInputs.id, id)).get();
export const inputByRequest = (conversationId: string, sender: string, requestId: string): ChatInputRow | undefined =>
  orm.select().from(chatInputs).where(and(eq(chatInputs.conversation_id, conversationId), eq(chatInputs.sender, sender), eq(chatInputs.request_id, requestId))).get();
export const queuedInputs = (projectId: string): ChatInputRow[] => orm.select().from(chatInputs).where(inProject(projectId, 'queued')).orderBy(asc(chatInputs.seq)).all();
export const startedInputs = (projectId?: string): ChatInputRow[] =>
  orm.select().from(chatInputs).where(projectId === undefined ? eq(chatInputs.status, 'started') : inProject(projectId, 'started')).orderBy(asc(chatInputs.seq)).all();
export const unknownInputs = (conversationId: string): ChatInputRow[] =>
  orm.select().from(chatInputs).where(and(eq(chatInputs.conversation_id, conversationId), eq(chatInputs.status, 'unknown'))).orderBy(asc(chatInputs.seq)).all();
export const projectsWithQueued = (): string[] => orm.selectDistinct({ id: chatInputs.project_id }).from(chatInputs).where(eq(chatInputs.status, 'queued')).all().map((row) => row.id);

export function admitInput(admission: InputAdmission, limit: number | null): ChatInputRow | null {
  return orm.transaction((tx) => {
    const queued = tx.select({ n: count() }).from(chatInputs).where(inProject(admission.project_id, 'queued')).get()?.n ?? 0;
    if (limit !== null && queued >= limit) return null;
    const last = tx.select({ seq: max(chatInputs.seq) }).from(chatInputs).where(eq(chatInputs.project_id, admission.project_id)).get()?.seq ?? 0;
    const now = Date.now();
    return tx.insert(chatInputs).values({ ...admission, status: 'queued', seq: last + 1, card: null, created: now, updated: now }).returning().get();
  });
}

export function changeInputs(ids: string[], change: InputChange): void {
  if (ids.length) orm.update(chatInputs).set({ ...change, updated: Date.now() }).where(inArray(chatInputs.id, ids)).run();
}

export function putInputsFirst(projectId: string, ids: string[], change: InputChange = {}): void {
  orm.transaction((tx) => {
    const first = tx.select({ seq: min(chatInputs.seq) }).from(chatInputs).where(eq(chatInputs.project_id, projectId)).get()?.seq ?? 0;
    ids.forEach((id, i) => tx.update(chatInputs).set({ ...change, seq: first - ids.length + i, updated: Date.now() }).where(eq(chatInputs.id, id)).run());
  });
}

export function pruneInputs(before: number): void {
  orm.delete(chatInputs).where(and(inArray(chatInputs.status, ENDED), lt(chatInputs.updated, before))).run();
}
