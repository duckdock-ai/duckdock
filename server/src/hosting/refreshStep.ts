import { addEvent, type PullRequestRow, type Stage, type Task } from '../db.js';
import { pushToPull } from '../flows/hosting.js';
import { commitPending } from '../platform/git.js';
import { git } from '../platform/gitRun.js';
import { m } from '../platform/i18n.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { RESULT, ends, holds, isHeld, waitsInPlace, type StepResult } from '../shapes/stepResult.shared.js';
import { CHECKS_POLL_MS, checksStep, livePull } from './checksStep.js';
import { watchLimitsOf } from './watch.js';
import { readPull } from './github.js';
import { asHostConnection } from './repos.js';
import { fetchBase, holdsBase, mergeBase } from './watchRead.js';

export const REFRESH_CONFLICT = 'conflict';
const SHORT_SHA = 7;
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function mergeFreshBase(task: Task, pull: PullRequestRow, stage: Stage): Promise<StepResult> {
  await commitPending(task);
  const merged = await mergeBase(task, pull, watchLimitsOf(task));
  if (!merged.clean && merged.held.length) return holds(m().refreshProtected(stage.name, merged.held.join(', ')));
  if (!merged.clean) return ends(REFRESH_CONFLICT, { note: m().refreshConflict(stage.name, pull.base_ref), input: m().watchFixConflict(pull.base_ref, merged.files.join(', ')) });
  const refused = await pushToPull(task, pull);
  if (refused) return holds(refused);
  const head = (await git(task.worktree ?? '', 'rev-parse', 'HEAD')).trim();
  addEvent(task.id, 'system', 'dock', m().refreshMerged(pull.base_ref, head.slice(0, SHORT_SHA)));
  return waitsInPlace(Date.now() + CHECKS_POLL_MS);
}

export async function refreshStep(task: Task, stage: Stage, since: number, withinMs: number): Promise<StepResult> {
  if (!task.worktree) return holds(m().noWorktree);
  const live = livePull(task, stage);
  if (isHeld(live)) return live;
  const { pull, acting } = live;
  const read = (await readPull(asHostConnection(acting), pull.repo, pull.number)).pull;
  if (!read) return holds(m().watchReadFailed(stage.name, pull.url));
  return refreshAgainst(task, stage, { ...pull, base_ref: read.base.ref }, { since, withinMs });
}

interface Clock { since: number; withinMs: number }
async function refreshAgainst(task: Task, stage: Stage, pull: PullRequestRow, { since, withinMs }: Clock): Promise<StepResult> {
  try { await fetchBase(task, pull); } catch (e) { return holds(m().refreshFetchFailed(stage.name, said(e))); }
  if (!(await holdsBase(task))) return mergeFreshBase(task, pull, stage);
  const read = await checksStep(task, stage, since, withinMs);
  if (read.kind === RESULT.waits) return waitsInPlace(read.until);
  if (read.kind !== RESULT.ends || read.outcome !== PASS) return read;
  return ends(PASS, { ...read, note: [m().refreshGreen(pull.base_ref), read.note].filter(Boolean).join('\n') });
}
