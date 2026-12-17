import { desc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { orm } from './connection.js';
import { newId } from './core.js';
import { evalCases, evalRuns, evalTrials, type EvalCase, type EvalRun, type EvalTrial } from './schema/index.js';

export { EVAL_CASE_STATES, EVAL_RUN_STATES, type EvalCase, type EvalCaseState, type EvalRun, type EvalRunState, type EvalTrial } from './schema/index.js';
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

const LISTED_RUNS = 50;
export type EvalRunChange = Partial<Pick<EvalRun, 'spent' | 'budget_hit' | 'state' | 'note' | 'ended'>>;
export const getEvalRun = (id: string): EvalRun | undefined => orm.select().from(evalRuns).where(eq(evalRuns.id, id)).get();
export const evalRunsOf = (projectId: string): EvalRun[] => orm.select().from(evalRuns).where(eq(evalRuns.project_id, projectId)).orderBy(desc(evalRuns.started)).limit(LISTED_RUNS).all();
export const evalRunsIn = (state: EvalRun['state']): EvalRun[] => orm.select().from(evalRuns).where(eq(evalRuns.state, state)).all();
export function addEvalRun(row: Omit<EvalRun, 'id' | 'spent' | 'budget_hit' | 'state' | 'note' | 'started' | 'ended'>): EvalRun {
  const added = orm.insert(evalRuns).values({ ...row, id: newId(), started: Date.now() }).returning().get();
  changed();
  return added;
}
export function setEvalRun(id: string, fields: EvalRunChange): EvalRun | undefined {
  const row = orm.update(evalRuns).set(fields).where(eq(evalRuns.id, id)).returning().get();
  changed();
  return row;
}
export const evalTrialsOf = (runId: string): EvalTrial[] => orm.select().from(evalTrials).where(eq(evalTrials.run_id, runId)).all();
export function keepEvalTrial(row: EvalTrial): void {
  orm.insert(evalTrials).values(row).onConflictDoUpdate({ target: [evalTrials.run_id, evalTrials.case_id, evalTrials.arm, evalTrials.rep], set: row }).run();
}
