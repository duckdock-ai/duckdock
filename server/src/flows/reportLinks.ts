import { isAbsolute, relative } from 'node:path';
import { z } from 'zod';
import { addEvent, evidenceOfTask, getTask, listEvents, type Task } from '../db.js';
import { taskChanges } from '../platform/git.js';
import { stepVisitStarted } from './flow.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { AgentRun } from './agentRun.js';
import { EVIDENCE_SOURCE, ITEMS_FIELD, OPEN_FIELD, recordEvidence } from './evidence.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';

export const PROPOSED_DETAIL = 'proposed';
const proposedShape = z.object({ [PROPOSED_DETAIL]: z.string() });
const missingShape = z.object({ missing: z.object({ tasks: z.array(z.string()).catch([]), files: z.array(z.string()).catch([]), commands: z.array(z.string()).catch([]) }) });
const callShape = z.object({ input: z.object({ command: z.string().optional(), url: z.string().optional() }) });
const MIN_EVIDENCE_CHARS = 8;
const TOOL_EVENT = 'tool';

const proposedBy = (taskId: string): Set<string> => new Set(listEvents(taskId).flatMap((event) => {
  const said = readJson(event.detail, proposedShape);
  return said ? [said[PROPOSED_DETAIL]] : [];
}));

function missingTasks(task: Task, ids: string[]): string[] {
  if (!ids.length) return [];
  const proposed = proposedBy(task.id);
  const fromHere = (id: string): boolean => { const one = getTask(id); return !!one && (one.called_by === task.id || proposed.has(id)); };
  return ids.filter((id) => !fromHere(id));
}

const pathIn = (worktree: string, path: string): string => (isAbsolute(path) ? relative(worktree, path) : path).replace(/^\.\//, '');

async function missingFiles(run: AgentRun, task: Task, paths: string[]): Promise<string[]> {
  if (!paths.length) return [];
  const changed = new Set(((await taskChanges(run.at.project, task)) ?? []).map((change) => change.path));
  return paths.filter((path) => !changed.has(pathIn(run.worktree, path)));
}

const oneLine = (command: string): string => command.replace(/\s+/g, ' ').trim();
const inCopy = (worktree: string, command: string): string => (worktree ? command.replaceAll(`${worktree}/`, '') : command);

function ranInStep(taskId: string, since: number): string[] {
  return listEvents(taskId).flatMap((event) => {
    if (event.kind !== TOOL_EVENT || event.ts < since) return [];
    const call = readJson(event.detail, callShape);
    return call ? [call.input.command, call.input.url].flatMap((said) => (said ? [oneLine(said)] : [])) : [];
  });
}
const backs = (claimed: string) => (ran: string): boolean => ran.includes(claimed) || (ran.length >= MIN_EVIDENCE_CHARS && claimed.includes(ran));

export function unrunChecks(taskId: string, worktree: string, commands: string[]): string[] {
  if (!commands.length) return [];
  const ran = ranInStep(taskId, stepVisitStarted(taskId));
  return commands.filter((command) => !ran.some(backs(oneLine(inCopy(worktree, command)))));
}

const checkedCommands = (run: AgentRun): string[] => [...new Set((run.outcome.result?.checks ?? []).map((check) => check.command))];

export async function reportLinksChecked(task: Task, run: AgentRun): Promise<void> {
  const { tasks, files } = run.outcome.claimed;
  const commands = checkedCommands(run);
  if (!tasks.length && !files.length && !commands.length) return;
  const now = getTask(task.id) ?? task;
  const missing = { tasks: missingTasks(now, tasks), files: await missingFiles(run, now, files), commands: unrunChecks(now.id, run.worktree, commands) };
  const open = missing.tasks.length + missing.files.length + missing.commands.length;
  await recordEvidence({ task: now, project: run.at.project, kind: EVIDENCE_KIND.links, step: run.at.stage.name, source: EVIDENCE_SOURCE.worker, status: open ? 'failed' : 'passed', data: { claimed: { tasks, files, commands }, missing, [OPEN_FIELD]: open, [ITEMS_FIELD]: [...missing.files, ...missing.commands, ...missing.tasks] } });
  if (open) addEvent(task.id, 'system', 'dock', m().reportLinksMissing(missing), { runId: run.state.runId });
}

export type Unfound = z.infer<typeof missingShape>['missing'];
export function unfoundLinks(taskId: string): Unfound | null {
  const last = evidenceOfTask(taskId).find((row) => row.kind === EVIDENCE_KIND.links && !row.stale);
  return last?.status === 'failed' ? readJson(last.data, missingShape)?.missing ?? null : null;
}

export function claimsBrief(taskId: string): string {
  const missing = unfoundLinks(taskId);
  return missing ? m().claimsUnbacked(m().reportLinksMissing(missing)) : '';
}
