import { addEvent, getProject, getTask, type Ask, type AskChoice, type Project, type Task } from '../db.js';
import { run as runCommand, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { projectUpdate } from '../projects/projectCommands.js';
import { autonomousBy, STARTED_ORIGIN } from '../shapes/autonomy.shared.js';
import type { AgentRuntime } from '../agents/adapters/types.js';
import { registerAskKind } from './askKinds.js';
import { openAsk } from './asks.js';
import { PlaceRefused } from './policy.js';
import type { AgentRun } from './agentRun.js';

export const UNSANDBOXED_ASK = 'unsandboxed';
const ON = 'on';
const ALLOWED: AskChoice = 'project';
const CHOICES: AskChoice[] = [ALLOWED, 'stop'];
const OUTSIDE_WORD = /^(\/|~|\\|[A-Za-z]:)|(^|[\\/])\.\.([\\/]|$)/;
const FLAG_VALUE = /^--?[^=]+=(.*)$/s;

export class AskedFirst extends Error {}

export const allowsUnsandboxedReads = (project: Pick<Project, 'unsandboxed_reads'>): boolean => project.unsandboxed_reads === ON;

export function unattended(task: Pick<Task, 'origin' | 'autonomy' | 'parent_id'>): boolean {
  if (task.origin === STARTED_ORIGIN) return true;
  const parent = task.parent_id ? getTask(task.parent_id) : undefined;
  return parent?.origin === STARTED_ORIGIN || autonomousBy(task, getTask) !== null;
}

const wordInside = (word: string): boolean => !OUTSIDE_WORD.test(FLAG_VALUE.exec(word)?.[1] ?? word);
export const wordsInside = (argv: string[]): boolean => argv.every(wordInside);

function allowForProject(ask: Ask, choice: AskChoice, actor: Actor): void {
  if (choice !== ALLOWED) return;
  runCommand(projectUpdate, { id: ask.project_id, unsandboxed_reads: ON }, actor);
  if (ask.task_id) addEvent(ask.task_id, 'system', 'dock', m().unsandboxedAllowed(getProject(ask.project_id)?.name ?? ''));
}

registerAskKind({ id: UNSANDBOXED_ASK, touches: () => false, covers: () => false, patternsOf: () => null, unmatched: 'ask', answered: allowForProject });

function askFirst(run: AgentRun): never {
  const ask = openAsk({
    kind: UNSANDBOXED_ASK, asker: 'task', subject: m().unsandboxedAsk, risk: m().unsandboxedRisk, place: run.at.project.repo_path, project_id: run.at.project.id,
    task_id: run.task.id, run_id: run.state.runId, agent: run.at.stage.name, person: run.task.author || null, patterns: null, options: CHOICES,
  });
  if (!run.outcome.asks.includes(ask.id)) run.outcome.asks.push(ask.id);
  throw new AskedFirst(m().unsandboxedAsk);
}

export function guardInsteadOfSandbox(run: AgentRun, runtime: AgentRuntime): void {
  if (!runtime.guardsEveryCall) throw new PlaceRefused(m().unsandboxedRuntime(runtime.label));
  if (!allowsUnsandboxedReads(getProject(run.at.project.id) ?? run.at.project)) {
    if (unattended(run.task)) throw new PlaceRefused(m().unsandboxedUnattended);
    askFirst(run);
  }
  run.guardOnly = true;
  addEvent(run.task.id, 'system', 'dock', m().unsandboxedStarted, { runId: run.state.runId });
}
