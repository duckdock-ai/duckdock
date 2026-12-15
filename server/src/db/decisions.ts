import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { orm } from './connection.js';
import { newId } from './core.js';
import { decisions, pending_accepts, type Decision, type PendingAccept } from './schema/index.js';

export { DECIDER_KINDS, DECISION_KINDS, type PendingAccept, type Decision, type DecisionKind, type DeciderKind } from './schema/index.js';
const DECISIONS_LISTED = 500;

export const addDecision = (row: Omit<Decision, 'id' | 'ts'>): Decision => orm.insert(decisions).values({ ...row, id: newId(), ts: Date.now() }).returning().get();
export const setDecisionPage = (id: string, pageId: string): void => { orm.update(decisions).set({ page_id: pageId }).where(eq(decisions.id, id)).run(); };
export const decisionsOfTask = (taskId: string): Decision[] => orm.select().from(decisions).where(eq(decisions.task_id, taskId)).orderBy(desc(decisions.ts)).all();
export const decisionsSince = (projectId: string, since: number): Decision[] => orm.select().from(decisions).where(and(eq(decisions.project_id, projectId), gte(decisions.ts, since))).orderBy(desc(decisions.ts)).limit(DECISIONS_LISTED).all();

export const holdAccept = (row: Omit<PendingAccept, 'ts'>): PendingAccept | undefined => orm.insert(pending_accepts).values({ ...row, ts: Date.now() }).onConflictDoNothing().returning().get();
export const pendingAccept = (taskId: string): PendingAccept | undefined => orm.select().from(pending_accepts).where(eq(pending_accepts.task_id, taskId)).get();
export const takeAccept = (taskId: string): PendingAccept | undefined => orm.delete(pending_accepts).where(eq(pending_accepts.task_id, taskId)).returning().get();
export const dueAccepts = (now: number): PendingAccept[] => orm.select().from(pending_accepts).where(lte(pending_accepts.due, now)).all();
export const nextAcceptAt = (): number | null => orm.select({ at: sql<number | null>`MIN(${pending_accepts.due})`.mapWith(Number) }).from(pending_accepts).get()?.at ?? null;
