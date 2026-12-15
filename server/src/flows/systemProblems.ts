import { createHash } from 'node:crypto';
import { z } from 'zod';
import { addEvent, getConnection, getTask, lastEndedRun, liftProblem, moveTask, noteReport, openProblem, openProblemWith, openSystemProblem, tasksFailedWith, tasksHeldBy, type Problem, type RunFailed, type Task } from '../db.js';
import { ACCOUNT_FAILURES, errorFailure } from '../agents/connections.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { announce, queueChanged } from '../platform/lifecycle.js';
import { MINUTE_MS } from '../platform/units.js';
import { stepTryBack } from './flow.js';

export const FINGERPRINT_CHARS = 120;
const FINGERPRINT_HEX = 16;
const DEFAULT_WINDOW_MINUTES = 60;
const MAX_WINDOW_MINUTES = 10_080;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const HEX_ID = /\b(?=[0-9a-f]*\d)[0-9a-f]{8,}\b/gi;
const LONG_NUMBER = /\d{4,}/g;
const PATH = /(?:\/[\w.@-]+){2,}/g;
const SPACES = /\s+/g;
const NOT_A_FAILURE = 'rate_limit';
const HOLDABLE = new Set<Task['status']>(['ready', 'running', 'review', 'blocked']);

export const normalizedError = (text: string): string =>
  text.toLowerCase().replace(UUID, '<id>').replace(PATH, '<path>').replace(HEX_ID, '<id>').replace(LONG_NUMBER, '<n>').replace(SPACES, ' ').trim().slice(0, FINGERPRINT_CHARS);
export const fingerprintOf = (parts: { failure: string; error: string; place: string }): string =>
  createHash('sha256').update(`${parts.place}\n${parts.failure}\n${normalizedError(parts.error)}`).digest('hex').slice(0, FINGERPRINT_HEX);

export interface FailedRun { error: string; failure?: string; refused?: string; refusedFor?: string; connectionId: string | null }
export function runFailedOf(run: FailedRun): RunFailed | null {
  const connection = run.connectionId ? getConnection(run.connectionId) : undefined;
  const failure = run.refused ? run.refusedFor === 'budget' ? run.refusedFor : connection && !connection.ok ? connection.reason : '' : run.failure ?? errorFailure(run.error);
  if (failure === NOT_A_FAILURE) return null;
  const place = run.connectionId ?? '';
  const account = ACCOUNT_FAILURES.has(failure);
  const fingerprint = account ? fingerprintOf({ place, failure, error: '' }) : run.refused || !failure ? null : fingerprintOf({ place, failure, error: run.error });
  return { failure: failure || 'unknown', error: run.error, fingerprint };
}

function hold(task: Task, problem: Problem, others: number, spent: boolean): void {
  if (spent) stepTryBack(task.id);
  noteReport(task.id, { held: null });
  moveTask(task.id, m().whySystemProblem, { status: 'ready', problem_id: problem.id, wake: null, activity: m().waitsForSystemProblem });
  addEvent(task.id, 'system', 'dock', m().joinedSystemProblem(others));
}

export function joinOpenProblem(taskId: string, fingerprint: string | null): boolean {
  const problem = fingerprint ? openProblemWith(fingerprint) : undefined;
  const task = getTask(taskId);
  if (!problem || !task) return false;
  hold(task, problem, tasksHeldBy(problem.id).length, false);
  announce('systemProblem', { problemId: problem.id, projectId: problem.project_id, what: problem.what, tasks: tasksHeldBy(problem.id).length, opened: false });
  return true;
}

export const problemHoldTasks = define({
  name: 'problem.hold_tasks', effect: 'write', lead: 'never', rules: 'free',
  description: 'Hold the task and every other task whose last run failed the same way within the given minutes as one system problem: they wait in the queue without spending tries, and a person sees one problem in For me. It only holds; lifting is for a person, a passing connection check or a run that works.',
  input: z.object({ task_id: z.string(), minutes: z.coerce.number().int().min(1).max(MAX_WINDOW_MINUTES).default(DEFAULT_WINDOW_MINUTES) }),
  run: ({ task_id, minutes }) => {
    const task = getTask(task_id);
    if (!task) throw new CommandError('not_found', m().taskNotFound);
    const run = lastEndedRun(task.id);
    if (!run?.fingerprint) throw new CommandError('invalid', m().problemNoFailure);
    const { problem, opened } = openSystemProblem({ project_id: task.project_id, what: run.error ?? '', fingerprint: run.fingerprint, connection_id: run.connection_id });
    const held = new Set(tasksHeldBy(problem.id));
    const joining = [task.id, ...tasksFailedWith(run.fingerprint, Date.now() - minutes * MINUTE_MS)].flatMap((id) => { const one = getTask(id); return one && !held.has(id) && HOLDABLE.has(one.status) && !one.problem_id ? [one] : []; });
    const unique = [...new Map(joining.map((one) => [one.id, one])).values()];
    for (const one of unique) hold(one, problem, held.size + unique.length - 1, one.status === 'running');
    announce('systemProblem', { problemId: problem.id, projectId: problem.project_id, what: problem.what, tasks: tasksHeldBy(problem.id).length, opened });
    return { problem_id: problem.id, held: tasksHeldBy(problem.id).length };
  },
});

export const problemProbe = define({
  name: 'problem.probe', effect: 'write', lead: 'ask', rules: 'free',
  description: 'Let one task of a system problem go back to the queue to try again. If it fails the same way it comes back to the problem without spending a try; if it works the problem lifts by itself.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    const problem = openProblem(id);
    if (!problem) throw new CommandError('not_found', m().problemGroupMissing);
    const first = tasksHeldBy(problem.id)[0];
    if (!first) return { released: null };
    moveTask(first, m().whyProbe, { problem_id: null, activity: '' });
    queueChanged();
    return { released: first };
  },
});

export function resolveSystemProblem(id: string, by: string): number {
  const problem = openProblem(id);
  if (!problem) throw new CommandError('not_found', m().problemGroupMissing);
  const held = tasksHeldBy(problem.id).length;
  liftProblem(problem, by);
  return held;
}
