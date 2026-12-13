import { and, desc, eq } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { orm } from './connection.js';
import './core.js';
import { improvements, type Improvement, type ImprovementState } from './schema/index.js';

export { EVAL_STATES, IMPROVEMENT_KINDS, IMPROVEMENT_SOURCES, IMPROVEMENT_STATES, type EvalState, type Improvement, type ImprovementKind, type ImprovementSource, type ImprovementState } from './schema/index.js';
const changed = () => announce({ type: 'state' });
const LISTED = 200;

export const getImprovement = (id: string): Improvement | undefined => orm.select().from(improvements).where(eq(improvements.id, id)).get();
export const improvementsOf = (projectId: string, status?: ImprovementState): Improvement[] => orm.select().from(improvements)
  .where(status ? and(eq(improvements.project_id, projectId), eq(improvements.status, status)) : eq(improvements.project_id, projectId))
  .orderBy(desc(improvements.created)).limit(LISTED).all();
export const improvementByPrint = (projectId: string, fingerprint: string): Improvement | undefined => orm.select().from(improvements)
  .where(and(eq(improvements.project_id, projectId), eq(improvements.fingerprint, fingerprint))).orderBy(desc(improvements.created)).limit(1).get();
export function addImprovement(row: Omit<Improvement, 'status' | 'eval_note' | 'reason' | 'result' | 'decided_by' | 'decided' | 'created'>): Improvement {
  const added = orm.insert(improvements).values({ ...row, created: Date.now() }).returning().get();
  changed();
  return added;
}
export function setImprovement(id: string, fields: Partial<Pick<Improvement, 'status' | 'eval' | 'eval_note' | 'reason' | 'result' | 'decided_by' | 'decided' | 'evidence'>>): Improvement | undefined {
  const row = orm.update(improvements).set(fields).where(eq(improvements.id, id)).returning().get();
  changed();
  return row;
}
