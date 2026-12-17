import { addEvent, type Project, type PullRequestRow, type Stage, type Task } from '../db.js';
import { EVIDENCE_SOURCE, recordEvidence } from '../flows/evidence.js';
import { pushToPull } from '../flows/hosting.js';
import { commitPending } from '../platform/git.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { RESULT, ends, holds, isHeld, waitsInPlace, type Held, type StepResult } from '../shapes/stepResult.shared.js';
import { CHECKS_POLL_MS, checksStep, livePull } from './checksStep.js';
import { readPull, type PullRead } from './github.js';
import { asHostConnection } from './repos.js';
import { watchLimitsOf } from './watch.js';
import { baseHead, fetchBase, holdsBase, mergeBase } from './watchRead.js';

export const REFRESH_CONFLICT = 'conflict';
export const FRESH_STALE = 'stale';
const SHORT_SHA = 7;
const GATE_WITHIN_MS = 1;
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const headOf = async (task: Task): Promise<string> => (await git(task.worktree ?? '', 'rev-parse', 'HEAD')).trim();

interface Fetched { pull: PullRequestRow; read: PullRead }
async function fetchedBase(task: Task, stage: Stage): Promise<Fetched | Held> {
  if (!task.worktree) return holds(m().noWorktree);
  const live = livePull(task, stage);
  if (isHeld(live)) return live;
  const read = (await readPull(asHostConnection(live.acting), live.pull.repo, live.pull.number)).pull;
  if (!read) return holds(m().watchReadFailed(stage.name, live.pull.url));
  const pull = { ...live.pull, base_ref: read.base.ref };
  try { await fetchBase(task, pull); } catch (e) { return holds(m().refreshFetchFailed(stage.name, said(e))); }
  return { pull, read };
}

async function noteFresh(task: Task, project: Project, stage: Stage, passed: boolean): Promise<void> {
  const data = { head: await headOf(task), base: await baseHead(task).catch(() => '') };
  await recordEvidence({ task, project, kind: EVIDENCE_KIND.fresh, step: stage.name, source: EVIDENCE_SOURCE.check, status: passed ? 'passed' : 'failed', data });
}

async function mergeFreshBase(task: Task, pull: PullRequestRow, stage: Stage): Promise<StepResult> {
  await commitPending(task);
  const merged = await mergeBase(task, pull, watchLimitsOf(task));
  if (!merged.clean && merged.held.length) return holds(m().refreshProtected(stage.name, merged.held.join(', ')));
  if (!merged.clean) return ends(REFRESH_CONFLICT, { note: m().refreshConflict(stage.name, pull.base_ref), input: m().watchFixConflict(pull.base_ref, merged.files.join(', ')) });
  const refused = await pushToPull(task, pull);
  if (refused) return holds(refused);
  addEvent(task.id, 'system', 'dock', m().refreshMerged(pull.base_ref, (await headOf(task)).slice(0, SHORT_SHA)));
  return waitsInPlace(Date.now() + CHECKS_POLL_MS);
}

export interface RefreshAt { project: Project; since: number; withinMs: number }
export async function refreshStep(task: Task, stage: Stage, { project, since, withinMs }: RefreshAt): Promise<StepResult> {
  const fetched = await fetchedBase(task, stage);
  if (isHeld(fetched)) return fetched;
  if (!(await holdsBase(task))) return mergeFreshBase(task, fetched.pull, stage);
  const read = await checksStep(task, stage, since, withinMs);
  if (read.kind === RESULT.waits) return waitsInPlace(read.until);
  if (read.kind !== RESULT.ends || read.outcome !== PASS) return read;
  await noteFresh(task, project, stage, true);
  return ends(PASS, { ...read, note: [m().refreshGreen(fetched.pull.base_ref), read.note].filter(Boolean).join('\n') });
}

const resultText = (result: StepResult): string => (result.kind === RESULT.holds ? result.text : result.kind === RESULT.ends ? result.note ?? '' : '');
async function freshProblem(task: Task, stage: Stage, { pull, read }: Fetched): Promise<string> {
  const head = await headOf(task);
  if (read.head.sha !== head) return m().checksMoved(read.head.sha.slice(0, SHORT_SHA), head.slice(0, SHORT_SHA));
  if (!(await holdsBase(task))) return m().freshBaseMoved(stage.name, pull.base_ref);
  const checks = await checksStep(task, stage, Date.now(), GATE_WITHIN_MS);
  if (checks.kind === RESULT.ends && checks.outcome === PASS) return '';
  return [m().freshNotGreen(stage.name, head.slice(0, SHORT_SHA)), resultText(checks)].filter(Boolean).join('\n');
}

export async function freshGate(task: Task, project: Project, stage: Stage): Promise<StepResult> {
  const fetched = await fetchedBase(task, stage);
  if (isHeld(fetched)) return fetched;
  const problem = await freshProblem(task, stage, fetched);
  await noteFresh(task, project, stage, !problem);
  if (problem) return ends(FRESH_STALE, { note: problem });
  return ends(PASS, { note: m().refreshGreen(fetched.pull.base_ref) });
}
