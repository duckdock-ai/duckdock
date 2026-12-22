import './kit/core.js';
import { beforeAll, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProject, getPipeline, getTask, listEvents, setTask, taskReport, updateProject, type Project, type Task } from '../src/db.js';
import { agentRoute, tick } from '../src/flows/dispatcher.js';
import { pipelineSave } from '../src/flows/pipelineCommands.js';
import { applyDefaultRules, seedRuleSets } from '../src/flows/ruleCommands.js';
import { pipelineFromTemplate } from '../src/flows/templateCommands.js';
import { syncStep } from '../src/plugins/core/dockSteps.js';
import { tasksLandedOn } from '../src/platform/merge.js';
import { ensureWorktree, commitWork, MergeConflict, syncWithBase } from '../src/platform/git.js';
import { announce } from '../src/platform/lifecycle.js';
import { run } from '../src/platform/command.js';
import { arrive, setWhereabouts } from '../src/people/people.ee.js';
import { taskCreate, taskRunFrom } from '../src/tasks/taskCommands.js';
import { watchOverlaps } from '../src/tasks/overlapWatch.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { git, repository } from './kit/git.js';
import { until } from './kit/wait.js';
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
function landByMerge(project: Project, landed: Task, file: string, text: string): void {
  const sign = ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid'];
  git(project.repo_path, 'checkout', '-q', '-b', 'landing');
  writeFileSync(join(project.repo_path, file), text);
  git(project.repo_path, 'add', '-A');
  git(project.repo_path, ...sign, 'commit', '-q', '-m', 'Tax line');
  git(project.repo_path, 'checkout', '-q', 'main');
  git(project.repo_path, ...sign, 'merge', '-q', '--no-ff', 'landing', '-m', `Merge ${landed.title}`, '-m', `DuckDock-Task: ${landed.id}`);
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
  landByMerge(project, tax, 'cart.ts', 'export const total = 1.2;\n');
  const said = await syncStep(project, totals, stage);
  expect(said).toMatchObject({ kind: 'ends', outcome: 'conflict' });
  const input = said.kind === 'ends' ? said.input ?? '' : '';
  expect(input).toContain('cart.ts');
  expect(input).toContain('Add the tax line');
});

test('a merge of the base that fails names the files it stopped on', async () => {
  const project = shop();
  const tax = run(taskCreate, { project_id: project.id, title: 'Add the tax line' }, operator);
  const totals = await inCopy(project, 'Round the totals', 'cart.ts', 'export const total = 2;\n');
  landByMerge(project, tax, 'cart.ts', 'export const total = 1.2;\n');
  const failed = await syncWithBase(project, totals).then(() => null, (error: unknown) => error);
  expect(failed).toBeInstanceOf(MergeConflict);
  expect(failed instanceof MergeConflict ? failed.files : []).toEqual(['cart.ts']);
  expect(await tasksLandedOn(totals.worktree ?? '', 'main', ['cart.ts'])).toEqual([tax.id]);
  expect(await tasksLandedOn(totals.worktree ?? '', 'main', [])).toEqual([]);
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

test('when the agents run out of rework rounds, the person is told plainly which landed change conflicts', async () => {
  const project = shop();
  const saved = run(pipelineSave, { project_id: project.id, name: 'Sync only', purpose: 'Bring in the base.', max_loops: 0, steps: [{ name: 'Write', type: 'work', agent: 'Coder' }, { name: 'Sync', type: 'sync' }] }, operator);
  const pipeline = getPipeline(saved.id);
  const sync = pipeline?.stages.find((one) => one.kind === STEP.sync);
  const tax = run(taskCreate, { project_id: project.id, title: 'Add the tax line' }, operator);
  const totals = await inCopy(project, 'Round the totals', 'cart.ts', 'export const total = 2;\n', pipeline?.id ?? null);
  landOnMain(project, tax, 'cart.ts', 'export const total = 1.2;\n');
  setTask(totals.id, { stage_id: sync?.id ?? null, status: 'ready' });
  updateProject(project.id, { slots: 1 });
  tick();
  const held = await until(async () => { const now = getTask(totals.id); return now?.status === 'review' ? now : undefined; }, MOVED_WITHIN_MS, 'the task to wait for the person');
  expect(taskReport(held).held?.text).toContain('What landed on main conflicts with this task in: cart.ts');
  const write = pipeline?.stages.find((one) => one.kind === STEP.work);
  expect(taskReport(held).held?.conflict).toEqual({ with: ['Add the tax line'], files: ['cart.ts'], tries: 0, back: write?.id ?? '' });
  updateProject(project.id, { slots: NO_SLOTS });
  run(taskRunFrom, { id: totals.id, step: write?.id ?? '', note: 'Keep the tax and round after it.' }, operator);
  const back = getTask(totals.id);
  expect(back?.stage_id).toBe(write?.id);
  expect(back?.pending_input).toContain('Keep the tax and round after it.');
});

test('a task on the route of one agent can be sent back from its sync step to the agent with a note', () => {
  const project = shop();
  const made = run(taskCreate, { project_id: project.id, title: 'Show discounts' }, operator);
  setTask(made.id, { status: 'review', stage_id: '$sync' });
  run(taskRunFrom, { id: made.id, step: '$agent', note: 'Keep the tax line.' }, operator);
  expect(getTask(made.id)).toMatchObject({ stage_id: '$agent' });
  expect(getTask(made.id)?.pending_input).toContain('Keep the tax line.');
});
