import { addEvent, getTask, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { autonomousBy, STARTED_ORIGIN } from '../shapes/autonomy.shared.js';
import type { AgentRuntime } from '../agents/adapters/types.js';
import { PlaceRefused } from './policy.js';
import type { AgentRun } from './agentRun.js';

const OUTSIDE_WORD = /^(\/|~|\\|[A-Za-z]:)|(^|[\\/])\.\.([\\/]|$)/;
const FLAG_VALUE = /^--?[^=]+=(.*)$/s;

export function unattended(task: Pick<Task, 'origin' | 'autonomy' | 'parent_id'>): boolean {
  if (task.origin === STARTED_ORIGIN) return true;
  const parent = task.parent_id ? getTask(task.parent_id) : undefined;
  return parent?.origin === STARTED_ORIGIN || autonomousBy(task, getTask) !== null;
}

const wordInside = (word: string): boolean => !OUTSIDE_WORD.test(FLAG_VALUE.exec(word)?.[1] ?? word);
export const wordsInside = (argv: string[]): boolean => argv.every(wordInside);

export function guardInsteadOfSandbox(run: AgentRun, runtime: AgentRuntime, readsOnly: boolean): void {
  if (!runtime.guardsEveryCall) throw new PlaceRefused(m().unsandboxedRuntime(runtime.label));
  run.guardOnly = true;
  addEvent(run.task.id, 'system', 'dock', readsOnly ? m().unsandboxedStarted : m().unsandboxedWorkStarted, { runId: run.state.runId });
}
