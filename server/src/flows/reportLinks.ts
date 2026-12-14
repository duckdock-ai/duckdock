import { isAbsolute, relative } from 'node:path';
import { z } from 'zod';
import { addEvent, getTask, listEvents, type Task } from '../db.js';
import { taskChanges } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { AgentRun } from './agentRun.js';
import { EVIDENCE_SOURCE, OPEN_FIELD, recordEvidence } from './evidence.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';

export const PROPOSED_DETAIL = 'proposed';
const proposedShape = z.object({ [PROPOSED_DETAIL]: z.string() });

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

export async function reportLinksChecked(task: Task, run: AgentRun): Promise<void> {
  const { tasks, files } = run.outcome.claimed;
  if (!tasks.length && !files.length) return;
  const now = getTask(task.id) ?? task;
  const missing = { tasks: missingTasks(now, tasks), files: await missingFiles(run, now, files) };
  const open = missing.tasks.length + missing.files.length;
  await recordEvidence({ task: now, project: run.at.project, kind: EVIDENCE_KIND.links, step: run.at.stage.name, source: EVIDENCE_SOURCE.worker, status: open ? 'failed' : 'passed', data: { claimed: { tasks, files }, missing, [OPEN_FIELD]: open } });
  if (open) addEvent(task.id, 'system', 'dock', m().reportLinksMissing(missing.tasks, missing.files), { runId: run.state.runId });
}
