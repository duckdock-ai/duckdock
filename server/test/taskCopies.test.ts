import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createProject, createTask, getProject, getTask, listEvents, setTask, updateProject, type Task } from '../src/db.js';
import { projectUpdate } from '../src/projects/projectCommands.js';
import { run, type Actor } from '../src/platform/command.js';
import { commitWork, ensureWorktree, listSnapshots } from '../src/platform/git.js';
import { DAY_MS } from '../src/platform/units.js';
import { projectCopies, projectCopiesClean, removeFinishedCopies } from '../src/tasks/taskCopies.js';
import { db } from '../src/db/connection.js';
import { migration } from '../src/db/migrations/20261221185940_copy_days.js';
import { KEEP_COPIES } from '../src/shapes/copies.shared.js';
import { repository } from './instance.js';

const operator: Actor = { kind: 'operator' };
const BUILD_BYTES = 4096;
const KEEP_DAYS = 2;
const repo = repository({ 'README.md': 'A repository for tests\n', '.gitignore': 'target/\n' });
const project = createProject({ name: 'Copies', repo_path: repo, base_branch: 'main', slots: 2 });
const LONG_AGO_DAYS = 365;
afterAll(() => rmSync(repo, { recursive: true, force: true }));

async function finishedTask(title: string, dirty: boolean): Promise<Task & { worktree: string }> {
  const task = createTask({ project_id: project.id, title, description: title });
  const copy = await ensureWorktree(project, task);
  writeFileSync(join(copy.worktree, `${task.id}.txt`), 'work\n');
  await commitWork(copy.worktree, title);
  mkdirSync(join(copy.worktree, 'target'), { recursive: true });
  writeFileSync(join(copy.worktree, 'target', 'build.bin'), 'x'.repeat(BUILD_BYTES));
  if (dirty) writeFileSync(join(copy.worktree, 'README.md'), 'changed and never committed\n');
  setTask(task.id, { worktree: copy.worktree, branch: copy.branch, status: 'done' });
  const now = getTask(task.id);
  if (!now?.worktree) throw new Error('the task lost its copy');
  return { ...now, worktree: now.worktree };
}

test('a project that was there before the setting keeps its finished copies through the first sweep, and a new one starts with a day', async () => {
  expect(project.copy_days).toBe(1);
  for (const statement of migration.statements.filter((one) => one.startsWith('UPDATE'))) db.run(statement);
  const kept = await finishedTask('Done before the update', false);
  await removeFinishedCopies(Date.now() + LONG_AGO_DAYS * DAY_MS);
  expect(existsSync(kept.worktree)).toBe(true);
  expect(getTask(kept.id)?.worktree).toBe(kept.worktree);
  expect((await run(projectCopiesClean, { project_id: project.id }, operator)).removed).toBe(1);
  run(projectUpdate, { id: project.id, copy_days: 'keep' }, operator);
  expect(getProject(project.id)?.copy_days).toBe(KEEP_COPIES);
});

test('a finished task\'s copy, ignored build folder and all, is counted and removed once the project\'s days have passed; one with uncommitted work stays', async () => {
  updateProject(project.id, { copy_days: KEEP_DAYS });
  const clean = await finishedTask('Clean finished work', false);
  const dirty = await finishedTask('Finished with loose changes', true);
  const listed = await run(projectCopies, { project_id: project.id }, operator);
  expect(listed.copies.map((one) => [one.title, one.finished, one.uncommitted])).toEqual([['Clean finished work', true, false], ['Finished with loose changes', true, true]]);
  expect(listed.bytes).toBeGreaterThan(BUILD_BYTES * 2);
  await removeFinishedCopies(Date.now());
  expect(existsSync(clean.worktree)).toBe(true);
  await removeFinishedCopies(Date.now() + (KEEP_DAYS + 1) * DAY_MS);
  expect(existsSync(clean.worktree)).toBe(false);
  expect(getTask(clean.id)?.worktree).toBeNull();
  expect(getTask(clean.id)?.branch).toBe(clean.branch);
  expect(listEvents(clean.id).some((event) => event.text.includes('working copy was removed'))).toBe(true);
  expect(existsSync(dirty.worktree)).toBe(true);
});

test('clean up removes every finished copy now and keeps uncommitted work as a snapshot', async () => {
  const left = await run(projectCopies, { project_id: project.id }, operator);
  expect(left.copies.map((one) => one.title)).toEqual(['Finished with loose changes']);
  const cleaned = await run(projectCopiesClean, { project_id: project.id }, operator);
  expect(cleaned.removed).toBe(1);
  expect(cleaned.bytes).toBe(left.bytes);
  expect((await run(projectCopies, { project_id: project.id }, operator)).copies).toEqual([]);
  expect((await listSnapshots(project)).map((one) => one.title)).toContain('Finished with loose changes');
});

test('a task reopened while the sweep works keeps its copy, and a copy whose state git cannot read stays', async () => {
  updateProject(project.id, { copy_days: KEEP_DAYS });
  const later = Date.now() + (KEEP_DAYS + 1) * DAY_MS;
  const first = await finishedTask('Swept first', false);
  const reopened = await finishedTask('Reopened during the sweep', false);
  const unreadable = await finishedTask('State unreadable', false);
  const index = execFileSync('git', ['-C', unreadable.worktree, 'rev-parse', '--git-path', 'index'], { encoding: 'utf8' }).trim();
  writeFileSync(isAbsolute(index) ? index : join(unreadable.worktree, index), 'not an index');
  const sweeping = removeFinishedCopies(later);
  setTask(reopened.id, { status: 'ready' });
  await sweeping;
  expect(existsSync(first.worktree)).toBe(false);
  expect(existsSync(reopened.worktree)).toBe(true);
  expect(getTask(reopened.id)?.worktree).toBe(reopened.worktree);
  expect(existsSync(unreadable.worktree)).toBe(true);
  expect(getTask(unreadable.id)?.worktree).toBe(unreadable.worktree);
});
