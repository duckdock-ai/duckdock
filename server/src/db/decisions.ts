import { and, desc, eq, gte } from 'drizzle-orm';
import { orm } from './connection.js';
import { newId } from './core.js';
import { decisions, type Decision } from './schema/index.js';

export { DECIDER_KINDS, DECISION_KINDS, type Decision, type DecisionKind, type DeciderKind } from './schema/index.js';
const DECISIONS_LISTED = 500;

export const addDecision = (row: Omit<Decision, 'id' | 'ts'>): Decision => orm.insert(decisions).values({ ...row, id: newId(), ts: Date.now() }).returning().get();
export const setDecisionPage = (id: string, pageId: string): void => { orm.update(decisions).set({ page_id: pageId }).where(eq(decisions.id, id)).run(); };
export const decisionsOfTask = (taskId: string): Decision[] => orm.select().from(decisions).where(eq(decisions.task_id, taskId)).orderBy(desc(decisions.ts)).all();
export const decisionsSince = (projectId: string, since: number): Decision[] => orm.select().from(decisions).where(and(eq(decisions.project_id, projectId), gte(decisions.ts, since))).orderBy(desc(decisions.ts)).limit(DECISIONS_LISTED).all();
