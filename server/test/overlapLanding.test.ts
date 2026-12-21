import { beforeAll, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProject, getTask, listEvents, setTask, type Project, type Task } from '../src/db.js';
import { agentRoute } from '../src/flows/dispatcher.js';
import { applyDefaultRules, seedRuleSets } from '../src/flows/ruleCommands.js';
import { pipelineFromTemplate } from '../src/flows/templateCommands.js';
import { syncStep } from '../src/plugins/core/dockSteps.js';
import { ensureWorktree, commitWork } from '../src/platform/git.js';
import { announce } from '../src/platform/lifecycle.js';
import { run } from '../src/platform/command.js';
import { arrive, setWhereabouts } from '../src/people/people.ee.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { watchOverlaps } from '../src/tasks/overlapWatch.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { git, repository, until } from './instance.js';
import { runRules } from '../src/flows/rules.js';
import '../src/flows/taskValues.js';

const MOVED_WITHIN_MS = 5000;
const NO_SLOTS = 0;
const operator = { kind: 'operator' } as const;
const writer = { id: 'writer', name: 'Writer', read_only: 0 };
beforeAll(() => { seedRuleSets(); watchOverlaps(); });

function shop(check = ''): Project {
  const repo = repository({ 'cart.ts': 'export const total = 1;\n', 'search.ts': 'export const rank = 1;\n' });
  const project = createProject({ name: 'Shop', repo_path: repo, base_branch: 'main', slots: NO_SLOTS });
  return check ? { ...project, check_command: check } : project;
}
async function inCopy(project: Project, title: string, file: string, text: string, pipeline_id: string | null = null): Promise<Task> {
  const made = run(taskCreate, { project_id: project.id, title }, operator);
  const copy = await ensureWorktree(project, made);
  writeFileSync(join(copy.worktree, file), text);
  await commitWork(copy.worktree, title);
  return setTask(made.id, { worktree: copy.worktree, branch: copy.branch, pipeline_id, touched: JSON.stringify({ files: [file], told: [], behind: [], at: 1 }) }) ?? made;
}
function landOnMain(project: Project, landed: Task, file: string, text: string): void {
  writeFileSync(join(project.repo_path, file), text);
  git(project.repo_path, 'add', '-A');
  git(project.repo_path, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', `Merge ${landed.title}`, '-m', `DuckDock-Task: ${landed.id}`);
}
const stage = { id: 'sync', name: 'Bring in the base', kind: STEP.sync, agent_id: '' };

test('a task with one agent brings in the base before it reaches the person', () => {
  expect(agentRoute(writer).map((one) => one.kind)).toEqual([STEP.work, STEP.check, STEP.sync, STEP.human, STEP.merge]);
});

test('bringing in the base passes at once when nothing landed, and merges and checks again when something did', async () => {
  const project = shop('true');
  const task = await inCopy(project, 'Round the totals', 'cart.ts', 'export const total = 2;\n');
  expect(await syncStep(project, task, stage)).toMatchObject({ kind: 'ends', outcome: 'pass' });
  landOnMain(project, task, 'search.ts', 'export const rank = 2;\n');
  const merged = await syncStep(project, getTask(task.id) ?? task, stage);
  expect(merged).toMatchObject({ kind: 'ends', outcome: 'pass' });
  expect(git(task.worktree ?? '', 'show', 'HEAD:search.ts')).toBe('export const rank = 2;');
  const red = shop('false');
  const other = await inCopy(red, 'Rank by price', 'search.ts', 'export const rank = 3;\n');
  landOnMain(red, other, 'cart.ts', 'export const total = 5;\n');
  expect(await syncStep(red, other, stage)).toMatchObject({ kind: 'ends', outcome: 'fail' });
});

test('a conflict with what landed goes back to the author with the files and the task that landed', async () => {
  const project = shop();
  const tax = run(taskCreate, { project_id: project.id, title: 'Add the tax line' }, operator);
  const totals = await inCopy(project, 'Round the totals', 'cart.ts', 'export const total = 2;\n');
  landOnMain(project, tax, 'cart.ts', 'export const total = 1.2;\n');
  const said = await syncStep(project, totals, stage);
  expect(said).toMatchObject({ kind: 'ends', outcome: 'conflict' });
  const input = said.kind === 'ends' ? said.input ?? '' : '';
  expect(input).toContain('cart.ts');
  expect(input).toContain('Add the tax line');
});

async function waitingBehind(person = false) {
  const project = shop();
  applyDefaultRules(project.id);
  const pipeline = run(pipelineFromTemplate, { template: 'three_reviewers' }, operator);
  const totals = await inCopy(project, 'Round the totals', 'cart.ts', 'export const total = 2;\n', pipeline.id);
  setTask(totals.id, { status: 'review', stage_id: 'person' });
  if (person) { arrive('ann', () => {}); setWhereabouts('ann', { project_id: project.id, view: 'board', task: totals.id }); }
  const tax = await inCopy(project, 'Add the tax line', 'cart.ts', 'export const total = 1.2;\n');
  announce('stepFinished', { taskId: tax.id, step: 'merge', kind: STEP.merge, outcome: 'pass' });
  return { totals, tax };
}

test('when an overlapping task lands, a task waiting for the person goes back to bring in the base', async () => {
  const { totals } = await waitingBehind();
  const moved = await until(async () => { const now = getTask(totals.id); return now?.stage_id === 'sync' ? now : undefined; }, MOVED_WITHIN_MS, 'the task to go back to the sync step');
  expect(['ready', 'running']).toContain(moved.status);
  expect(listEvents(totals.id).some((event) => event.text.includes('Add the tax line') && event.text.includes('cart.ts'))).toBe(true);
});

test('a task the person has open is not pulled away from them', async () => {
  const { totals, tax } = await waitingBehind(true);
  await runRules('base.moved', totals.id, { landed: tax.id, title: tax.title, files: 'cart.ts', step: 'sync' }, []);
  expect(getTask(totals.id)).toMatchObject({ stage_id: 'person', status: 'review' });
});
