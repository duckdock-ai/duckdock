import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, getProject, getTask, setTask, type Task } from '../src/db.js';
import { tick } from '../src/flows/dispatcher.js';
import { run } from '../src/platform/command.js';
import { projectUpdate } from '../src/projects/projectCommands.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { until } from './instance.js';

const STARTED_WITHIN_MS = 5000;
const TWO_SLOTS = 2;
const operator = { kind: 'operator' } as const;

function shop(name: string) {
  return createProject({ name, repo_path: mkdtempSync(join(tmpdir(), 'duckdock-queue-')), base_branch: 'main', slots: TWO_SLOTS });
}
function queuedTask(projectId: string, title: string, files: string[], updated: number, props?: Record<string, unknown>): Task {
  const made = run(taskCreate, { project_id: projectId, title, ...(props ? { props } : {}) }, operator);
  return setTask(made.id, { status: 'ready', touched: JSON.stringify({ files, told: [], behind: [], at: 1 }), updated }) ?? made;
}
function runningOn(projectId: string, files: string[]): void {
  const made = run(taskCreate, { project_id: projectId, title: 'Rework the cart totals' }, operator);
  setTask(made.id, { status: 'running', touched: JSON.stringify({ files, told: [], behind: [], at: 1 }) });
}
const left = async (tasks: Task[]) => until(async () => { const gone = tasks.filter((one) => getTask(one.id)?.status !== 'ready'); return gone.length ? gone.map((one) => one.title) : undefined; }, STARTED_WITHIN_MS, 'a task to leave the queue');

test('by default a waiting task that changes other files starts before an older one on the files a running task changes', async () => {
  const project = shop('Apart');
  runningOn(project.id, ['src/cart.ts']);
  const older = queuedTask(project.id, 'Round the totals', ['src/cart.ts'], 1);
  const newer = queuedTask(project.id, 'Rank the search', ['src/search.ts'], 2);
  tick();
  expect(await left([older, newer])).toEqual(['Rank the search']);
});

test('together keeps the plain order of priority and age', async () => {
  const project = shop('Together');
  run(projectUpdate, { id: project.id, queue_overlaps: 'together' }, operator);
  expect(getProject(project.id)?.queue_overlaps).toBe('together');
  runningOn(project.id, ['src/cart.ts']);
  const older = queuedTask(project.id, 'Round the totals', ['src/cart.ts'], 1);
  const newer = queuedTask(project.id, 'Rank the search', ['src/search.ts'], 2);
  tick();
  expect(await left([older, newer])).toEqual(['Round the totals']);
});

test('a higher priority still starts first, even on the same files as a running task', async () => {
  const project = shop('Priority');
  runningOn(project.id, ['src/cart.ts']);
  const urgent = queuedTask(project.id, 'Fix the checkout crash', ['src/cart.ts'], 2, { Priority: 'Urgent' });
  const plain = queuedTask(project.id, 'Rank the search', ['src/search.ts'], 1);
  tick();
  expect(await left([urgent, plain])).toEqual(['Fix the checkout crash']);
});
