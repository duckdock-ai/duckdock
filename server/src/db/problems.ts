import { and, desc, eq, isNull } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { redacted } from '../platform/redact.js';
import { orm } from './connection.js';
import './core.js';
import { problems, type Problem } from './schema/index.js';

export { PROBLEM_PLACES, type Problem } from './schema/index.js';
const LISTED = 200;

export function addProblem(row: Omit<Problem, 'created' | 'resolved' | 'resolved_by'>): Problem {
  const added = orm.insert(problems).values({ ...row, what: redacted(row.what), seen: redacted(row.seen), created: Date.now() }).returning().get();
  announce({ type: 'state' });
  return added;
}
export const openProblemsOf = (projectId: string): Problem[] => orm.select().from(problems)
  .where(and(eq(problems.project_id, projectId), isNull(problems.resolved))).orderBy(desc(problems.created)).limit(LISTED).all();
export function resolveProblems(ids: string[], by: string): number {
  const now = Date.now();
  const done = ids.filter((id) => orm.update(problems).set({ resolved: now, resolved_by: by }).where(and(eq(problems.id, id), isNull(problems.resolved))).run().changes > 0).length;
  if (done) announce({ type: 'state' });
  return done;
}
