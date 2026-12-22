import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 30_000;
const TEST_WITHIN_MS = 90_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string(), delivered: z.string(), worktree: z.string().nullable(), branch: z.string().nullable() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const delivered = z.object({ into: z.string(), method: z.string(), before: z.string(), after: z.string(), files: z.array(z.object({ path: z.string() })), cleanup: z.string() });

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n', 'notes.txt': 'mine\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Merges' }, idShape)).id;
}, TEST_WITHIN_MS);

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

async function deliver(name: string, file: string, settings: Record<string, string>) {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name, purpose: 'Write a file, then merge it.',
    steps: [{ name: 'Write', type: 'command', settings: { command: `echo made > ${file}` } }, { name: 'Agree', type: 'human' }, { name: 'Merge', type: 'merge', settings }],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: `Make ${file}`, pipeline: pipeline.id, start: true }, idShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'review' ? true : undefined), STEP_WITHIN_MS, 'the person step');
  await dock.call('task.approve', { id: task.id }, z.unknown());
  return until(async () => { const now = (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id); return now?.status === 'done' ? now : undefined; }, STEP_WITHIN_MS, 'the merge');
}

test('a squash merge lands one commit on the target while the person works on another branch with changes', async () => {
  git(repo, 'checkout', '-q', '-b', 'my-work');
  writeFileSync(join(repo, 'notes.txt'), 'mine, not saved\n');
  const task = await deliver('Squash it', 'squashed.txt', { merge_method: 'squash', merge_title: 'Add {{task.title}}' });
  const result = delivered.parse(JSON.parse(task.delivered));
  expect(result.into).toBe('main');
  expect(result.files.map((f) => f.path)).toEqual(['squashed.txt']);
  expect(git(repo, 'log', '-1', '--format=%P', 'main').trim().split(' ').length).toBe(1);
  expect(git(repo, 'log', '-1', '--format=%s', 'main').trim()).toBe('Add Make squashed.txt');
  expect(readFileSync(join(repo, 'notes.txt'), 'utf8')).toBe('mine, not saved\n');
  expect(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD').trim()).toBe('my-work');
}, TEST_WITHIN_MS);

test('a merge onto the checked-out target moves the person copy forward and can clean up the branch', async () => {
  git(repo, 'checkout', '-q', '--', 'notes.txt');
  git(repo, 'checkout', '-q', 'main');
  const task = await deliver('Merge it', 'merged.txt', { merge_method: 'merge', merge_cleanup: 'on' });
  const result = delivered.parse(JSON.parse(task.delivered));
  expect(git(repo, 'log', '-1', '--format=%P', 'main').trim().split(' ').length).toBe(2);
  expect(readFileSync(join(repo, 'merged.txt'), 'utf8')).toBe('made\n');
  expect(result.cleanup).toBe('removed');
  expect(task.worktree).toBeNull();
  expect(git(repo, 'branch', '--list', task.branch ?? '').trim()).toBe('');
}, TEST_WITHIN_MS);

test('a value that is not one of the choices is refused when the pipeline is saved', async () => {
  const refused = await dock.call('pipeline.save', { project_id: projectId, name: 'Odd', purpose: 'x', steps: [{ name: 'Agree', type: 'human' }, { name: 'Merge', type: 'merge', settings: { merge_method: 'octopus' } }] }, idShape).catch((e: unknown) => String(e));
  expect(String(refused)).toContain('merge_method');
}, TEST_WITHIN_MS);

test('rebase and fast-forward leave a straight history with no merge commit', async () => {
  for (const [method, file] of [['rebase', 'rebased.txt'], ['ff', 'forwarded.txt']] as const) {
    const task = await deliver(`By ${method}`, file, { merge_method: method });
    const result = delivered.parse(JSON.parse(task.delivered));
    expect(result.method).toBe(method);
    expect(git(repo, 'log', '-1', '--format=%P', 'main').trim().split(' ').length).toBe(1);
    expect(git(repo, 'show', `main:${file}`).trim()).toBe('made');
  }
}, TEST_WITHIN_MS);

test('a squash merge is undone by one new commit that takes the change back out', async () => {
  git(repo, 'checkout', '-q', 'main');
  const task = await deliver('Undo me', 'undone.txt', { merge_method: 'squash' });
  expect(git(repo, 'show', 'main:undone.txt').trim()).toBe('made');
  await dock.call('task.undo', { id: task.id }, z.unknown());
  expect(() => git(repo, 'show', 'main:undone.txt')).toThrow();
  expect(git(repo, 'log', '-1', '--format=%s', 'main')).toStartWith('Undo ');
  const state = await dock.call('task.merged', { id: task.id }, z.object({ merged: z.boolean(), undone: z.boolean() }));
  expect(state).toEqual({ merged: true, undone: true });
}, TEST_WITHIN_MS);

test('before the person agrees, the task shows where, how and how much it will merge', async () => {
  git(repo, 'checkout', '-q', 'main');
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Look first', purpose: 'Write, then wait.',
    steps: [{ name: 'Write', type: 'command', settings: { command: 'echo seen > seen.txt' } }, { name: 'Agree', type: 'human' }, { name: 'Merge', type: 'merge', settings: { merge_method: 'squash' } }],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Look before merging', pipeline: pipeline.id, start: true }, idShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'review' ? true : undefined), STEP_WITHIN_MS, 'the person step');
  const outlook = await dock.get(`/api/tasks/${task.id}/mergeable`, z.object({ into: z.string(), method: z.string(), files: z.number(), behind: z.number(), conflicts: z.array(z.string()) }));
  expect(outlook).toMatchObject({ into: 'main', method: 'squash', files: 1, behind: 0, conflicts: [] });
}, TEST_WITHIN_MS);

test('a task that merges twice shows the merge ahead of the decision it waits for, not the first merge of its pipeline', async () => {
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'branch', '-f', 'develop', 'main');
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId, name: 'Two merges', purpose: 'Write, merge into develop, then into main.',
    steps: [{ name: 'Write', type: 'command', settings: { command: 'echo twice > twice.txt' } }, { name: 'Agree', type: 'human' }, { name: 'Merge develop', type: 'merge', settings: { into: 'develop' } }, { name: 'Agree again', type: 'human' }, { name: 'Merge main', type: 'merge', settings: { into: 'main', merge_method: 'squash' } }],
  }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Merge twice', pipeline: pipeline.id, start: true }, idShape);
  const reviewed = () => until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'review' ? true : undefined), STEP_WITHIN_MS, 'the person step');
  const outlookShape = z.object({ into: z.string(), method: z.string() });
  await reviewed();
  expect(await dock.get(`/api/tasks/${task.id}/mergeable`, outlookShape)).toMatchObject({ into: 'develop', method: 'merge' });
  await dock.call('task.approve', { id: task.id }, z.unknown());
  const mergedIntoDevelop = () => { try { return git(repo, 'show', 'develop:twice.txt').trim() === 'twice' ? true : undefined; } catch { return undefined; } };
  await until(async () => mergedIntoDevelop(), STEP_WITHIN_MS, 'the first merge');
  await reviewed();
  expect(await dock.get(`/api/tasks/${task.id}/mergeable`, outlookShape)).toMatchObject({ into: 'main', method: 'squash' });
}, TEST_WITHIN_MS);
