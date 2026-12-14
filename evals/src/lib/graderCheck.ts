import { join } from 'node:path';
import type { BatteryTask } from '../battery/types.js';
import { applyEdits, BASE_BRANCH, buildFixture, checkoutAt, PREPARE } from './fixture.js';
import { nothingMade, type Grade, type GradeContext } from './grade.js';

export const BARE_MAX = 0.5;
export const FULL = 1;

const empty = (checkout: string): GradeContext => ({ checkout, changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade() });

export interface GraderCheck { bare: Grade; solved: Grade; ok: boolean }

export async function checkGrader(task: BatteryTask, root: string): Promise<GraderCheck> {
  const repo = join(root, task.id, 'repo');
  const prepare = task.prepareCommand ?? PREPARE;
  await buildFixture(repo, task.fixture, task.source);
  const bareTree = join(root, task.id, 'bare');
  await checkoutAt(repo, BASE_BRANCH, bareTree, prepare);
  const bare = await task.grade(empty(bareTree));
  const solvedTree = join(root, task.id, 'solved');
  await checkoutAt(repo, BASE_BRANCH, solvedTree, prepare);
  applyEdits(solvedTree, task.reference.edits);
  const solved = await task.grade({ ...empty(solvedTree), ...task.reference.context, checkout: solvedTree });
  return { bare, solved, ok: bare.score <= BARE_MAX && solved.score === FULL };
}
