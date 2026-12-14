import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import '../src/flows/rules.js';
import '../src/tasks/taskCommands.js';
import { createProject, createTask, listTasks, shippedSet, type Task } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { ruleSetApply, seedRuleSets } from '../src/flows/ruleCommands.js';
import { proposeGotcha } from '../src/knowledge/fromFindings.js';
import { m } from '../src/platform/i18n.js';

const repo = mkdtempSync(join(tmpdir(), 'duckdock-make-check-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
const WAIT_MS = 2000;
const STEP_MS = 20;
const operator = { kind: 'operator' as const };
const project = createProject({ name: 'Checks', repo_path: repo, base_branch: 'main', slots: 1 });
const finding = { file: 'src/api/orders.ts', line: 12, severity: 'major', text: 'The handler swallows the error of the database call' };
const madeChecks = (): Task[] => listTasks().filter((task) => task.project_id === project.id && task.title.startsWith(m().makeCheckTitle('')));
async function settled<T>(read: () => T, done: (value: T) => boolean): Promise<T> {
  for (let waited = 0; waited < WAIT_MS && !done(read()); waited += STEP_MS) await new Promise((resolve) => setTimeout(resolve, STEP_MS));
  return read();
}

test('a review finding that comes back in the same place becomes a backlog task to make it a check, through a shipped rule set', async () => {
  seedRuleSets();
  const set = shippedSet('make_it_a_check');
  expect(set).toBeDefined();
  await run(ruleSetApply, { set_id: set?.id ?? '', project_id: project.id }, operator);
  proposeGotcha(createTask({ project_id: project.id, title: 'Orders page' }), 'Review', [finding]);
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS / 4));
  expect(madeChecks()).toEqual([]);
  const second = createTask({ project_id: project.id, title: 'Refunds' });
  proposeGotcha(second, 'Review', [finding]);
  const made = await settled(madeChecks, (tasks) => tasks.length > 0);
  expect(made).toHaveLength(1);
  expect(made[0]?.status).toBe('backlog');
  expect(made[0]?.title).toBe(m().makeCheckTitle(finding.text));
  expect(made[0]?.description).toContain('src/api/orders.ts');
  expect(made[0]?.description).toContain(second.id);
});
