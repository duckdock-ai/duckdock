import { addEvent, getTask, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { autonomousBy, STARTED_ORIGIN } from '../shapes/autonomy.shared.js';
import type { AgentRuntime } from '../agents/adapters/types.js';
import { PlaceRefused } from './policy.js';
import type { AgentRun } from './agentRun.js';
import { outsideOf } from './commandMatch.js';
import { ASSIGNMENT, baseName } from './commandFloor.js';
import { positional } from './shellCalls.js';
import { commandLines } from '../platform/shellWords.js';

const WORD_VALUE = /^(?:--?[^=]+|[A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const DIRECTORY_CHANGES = ['cd', 'pushd', 'popd'];

export function unattended(task: Pick<Task, 'origin' | 'autonomy' | 'parent_id'>): boolean {
  if (task.origin === STARTED_ORIGIN) return true;
  const parent = task.parent_id ? getTask(task.parent_id) : undefined;
  return parent?.origin === STARTED_ORIGIN || autonomousBy(task, getTask) !== null;
}

const valueOf = (word: string): string => WORD_VALUE.exec(word)?.[1] ?? word;
function leavesForUnknownPlace(argv: string[]): boolean {
  const start = argv.findIndex((word) => !ASSIGNMENT.test(word));
  const call = start < 0 ? [] : argv.slice(start);
  return DIRECTORY_CHANGES.includes(baseName(call[0] ?? '')) && !positional(call.slice(1)).length;
}
const lineInside = (argv: string[], folder: string): boolean => !leavesForUnknownPlace(argv) && argv.every((word) => !outsideOf(valueOf(word), folder));
export const commandInside = (command: string, folder: string): boolean => commandLines(command).every((argv) => lineInside(argv, folder));

export function guardInsteadOfSandbox(run: AgentRun, runtime: AgentRuntime, readsOnly: boolean): void {
  if (!runtime.guardsEveryCall) throw new PlaceRefused(m().unsandboxedRuntime(runtime.label));
  run.guardOnly = true;
  addEvent(run.task.id, 'system', 'dock', readsOnly ? m().unsandboxedStarted : m().unsandboxedWorkStarted, { runId: run.state.runId });
}
