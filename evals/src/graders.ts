import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BATTERY } from './battery/index.js';
import type { BatteryTask } from './battery/types.js';
import { applyEdits, BASE_BRANCH, buildFixture, checkoutAt } from './lib/fixture.js';
import type { GradeContext } from './lib/grade.js';
import { cellRoot } from './lib/places.js';

const BARE_MAX = 0.5;
const FULL = 1;

const empty = (checkout: string): GradeContext => ({ checkout, changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0 });

async function check(task: BatteryTask, root: string) {
  const repo = join(root, task.id, 'repo');
  await buildFixture(repo, task.fixture);
  const bareTree = join(root, task.id, 'bare');
  await checkoutAt(repo, BASE_BRANCH, bareTree);
  const bare = await task.grade(empty(bareTree));
  const solvedTree = join(root, task.id, 'solved');
  await checkoutAt(repo, BASE_BRANCH, solvedTree);
  applyEdits(solvedTree, task.reference.edits);
  const solved = await task.grade({ ...empty(solvedTree), ...task.reference.context, checkout: solvedTree });
  return { bare, solved };
}

async function main() {
  const root = mkdtempSync(join(cellRoot(), 'graders-'));
  let wrong = 0;
  try {
    for (const task of BATTERY) {
      const { bare, solved } = await check(task, root);
      const ok = bare.score <= BARE_MAX && solved.score === FULL;
      if (!ok) wrong += 1;
      console.log(`${ok ? 'ok  ' : 'BAD '} ${task.id}: untouched ${bare.score}, reference ${solved.score}`);
      if (!ok) for (const note of [...bare.notes.map((n) => `untouched ${n}`), ...solved.notes.map((n) => `reference ${n}`)]) console.log(`       ${note}`);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
  process.exit(wrong ? 1 : 0);
}

await main();
