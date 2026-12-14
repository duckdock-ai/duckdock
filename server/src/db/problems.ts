import { and, desc, eq, isNull } from 'drizzle-orm';
import { announce } from '../platform/bus.js';
import { announce as told, queueChanged } from '../platform/lifecycle.js';
import { m } from '../platform/i18n.js';
import { addEvent } from './tasks.js';
import { redacted } from '../platform/redact.js';
import { orm } from './connection.js';
import { newId } from './core.js';
import { problems, tasks, type Problem } from './schema/index.js';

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

export const openProblemWith = (fingerprint: string): Problem | undefined => orm.select().from(problems).where(and(eq(problems.fingerprint, fingerprint), isNull(problems.resolved))).get();
export const openProblem = (id: string): Problem | undefined => orm.select().from(problems).where(and(eq(problems.id, id), isNull(problems.resolved))).get();
export const openProblemsOfConnection = (connectionId: string): Problem[] => orm.select().from(problems).where(and(eq(problems.connection_id, connectionId), isNull(problems.resolved))).all();
export const openSystemProblems = (): Problem[] => orm.select().from(problems).where(and(eq(problems.place, 'system'), isNull(problems.resolved))).orderBy(desc(problems.created)).limit(LISTED).all();
export function openSystemProblem(row: Pick<Problem, 'project_id' | 'what' | 'fingerprint' | 'connection_id'>): { problem: Problem; opened: boolean } {
  const fingerprint = row.fingerprint ?? '';
  const before = openProblemWith(fingerprint);
  if (before) return { problem: before, opened: false };
  orm.insert(problems).values({ id: newId(), project_id: row.project_id, task_id: null, place: 'system', what: redacted(row.what), seen: '', agent: '', run_id: null, fingerprint, connection_id: row.connection_id, created: Date.now() }).onConflictDoNothing().run();
  announce({ type: 'state' });
  const problem = openProblemWith(fingerprint);
  if (!problem) throw new Error(`no open problem for ${fingerprint}`);
  return { problem, opened: true };
}
export const tasksHeldBy = (problemId: string): string[] => orm.select({ id: tasks.id }).from(tasks).where(eq(tasks.problem_id, problemId)).all().map((row) => row.id);
export const LIFTED_BY = { check: 'check', run: 'run' } as const;
export function liftProblem(problem: Problem, by: string): string[] {
  const held = tasksHeldBy(problem.id);
  orm.update(problems).set({ resolved: Date.now(), resolved_by: by }).where(and(eq(problems.id, problem.id), isNull(problems.resolved))).run();
  orm.update(tasks).set({ problem_id: null, activity: '' }).where(eq(tasks.problem_id, problem.id)).run();
  const shown = by === LIFTED_BY.check ? m().liftedByCheck : by === LIFTED_BY.run ? m().liftedByRun : m().liftedByPerson(by);
  for (const taskId of held) addEvent(taskId, 'system', 'dock', m().systemProblemLifted(shown));
  announce({ type: 'state' });
  told('systemProblemLifted', { problemId: problem.id, projectId: problem.project_id, by });
  queueChanged();
  return held;
}
export const liftProblemsOfConnection = (connectionId: string, by: string): void => {
  for (const problem of openProblemsOfConnection(connectionId)) liftProblem(problem, by);
};
