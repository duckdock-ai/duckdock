import { join } from 'node:path';
import type { BatteryTask } from '../battery/types.js';
import { applyEdits, BASE_BRANCH, buildFixture, checkoutAt, PREPARE } from './fixture.js';
import { nothingMade, type Grade, type GradeContext } from './grade.js';
import { must } from './shell.js';

export const BARE_MAX = 0.5;
export const FULL = 1;

const empty = (checkout: string): GradeContext => ({ checkout, changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade(), calls: null });

export interface GraderCheck { bare: Grade; solved: Grade[]; ok: boolean }

const hasReference = (task: BatteryTask) => task.reference.edits.length > 0 || !!task.reference.patch || Object.keys(task.reference.context).length > 0;

async function solvedTree(task: BatteryTask, repo: string, root: string, prepare: string): Promise<string> {
  const tree = join(root, task.id, 'solved');
  await checkoutAt(repo, BASE_BRANCH, tree, prepare);
  applyEdits(tree, task.reference.edits);
  if (task.reference.patch) await must(['git', 'apply', '--whitespace=nowarn', '-'], { cwd: tree, input: new TextEncoder().encode(task.reference.patch) });
  return tree;
}

export async function checkGrader(task: BatteryTask, root: string, referenceRuns = 1): Promise<GraderCheck> {
  const repo = join(root, task.id, 'repo');
  const prepare = task.prepareCommand ?? PREPARE;
  await buildFixture(repo, task.fixture, task.source);
  const bareTree = join(root, task.id, 'bare');
  await checkoutAt(repo, BASE_BRANCH, bareTree, prepare);
  const bare = await task.grade(empty(bareTree));
  if (!hasReference(task)) return { bare, solved: [], ok: bare.score <= BARE_MAX };
  const tree = await solvedTree(task, repo, root, prepare);
  const solved: Grade[] = [];
  for (let run = 0; run < referenceRuns; run++) solved.push(await task.grade({ ...empty(tree), ...task.reference.context, checkout: tree }));
  return { bare, solved, ok: bare.score <= BARE_MAX && solved.every((grade) => grade.score === FULL) };
}
