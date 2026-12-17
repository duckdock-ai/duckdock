import { desc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { orm } from './connection.js';
import { newId } from './core.js';
import { evalCases, type EvalCase } from './schema/index.js';

export { EVAL_CASE_STATES, type EvalCase, type EvalCaseState } from './schema/index.js';
const changed = () => announce({ type: 'state' });
const LISTED_CASES = 500;

export type EvalCaseChange = Partial<Pick<EvalCase, 'title' | 'request' | 'checks' | 'rubric' | 'pipeline_id' | 'agent_id' | 'state' | 'check_note'>>;

export const getEvalCase = (id: string): EvalCase | undefined => orm.select().from(evalCases).where(eq(evalCases.id, id)).get();
export const evalCasesOf = (projectId: string): EvalCase[] => orm.select().from(evalCases).where(eq(evalCases.project_id, projectId)).orderBy(desc(evalCases.created)).limit(LISTED_CASES).all();
export const listEvalCasesIn = (state: EvalCase['state']): EvalCase[] => orm.select().from(evalCases).where(eq(evalCases.state, state)).all();
export function addEvalCase(row: Omit<EvalCase, 'id' | 'state' | 'check_note' | 'created' | 'updated'>): EvalCase {
  const now = Date.now();
  const added = orm.insert(evalCases).values({ ...row, id: newId(), created: now, updated: now }).returning().get();
  changed();
  return added;
}
export function setEvalCase(id: string, fields: EvalCaseChange): EvalCase | undefined {
  const row = orm.update(evalCases).set({ ...fields, updated: Date.now() }).where(eq(evalCases.id, id)).returning().get();
  changed();
  return row;
}
export function dropEvalCase(id: string): void {
  orm.delete(evalCases).where(eq(evalCases.id, id)).run();
  changed();
}
