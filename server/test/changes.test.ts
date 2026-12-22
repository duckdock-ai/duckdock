import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const made = z.object({ id: z.string() });
const changes = z.object({ branch: z.string(), base: z.string(), files: z.array(z.object({ path: z.string(), status: z.string(), additions: z.number(), deletions: z.number() })) });
const change = z.object({ before: z.string().nullable(), after: z.string().nullable(), binary: z.boolean() });
const commit = (repo: string, message: string) => { git(repo, 'add', '-A'); git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', message); };

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n', 'old.txt': 'goes away\n', '.gitignore': 'secret.env\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Changes' }, made)).id;
  git(repo, 'checkout', '-q', '-b', 'feature');
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'src', 'price.ts'), 'export const price = 1;\n');
  commit(repo, 'Add the price');
  writeFileSync(join(repo, 'README.md'), 'A repository for tests\nWith one more line\n');
  writeFileSync(join(repo, 'notes.md'), 'first\nsecond\n');
  writeFileSync(join(repo, 'secret.env'), 'KEY=1\n');
  rmSync(join(repo, 'old.txt'));
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

test('the working copy lists what differs from the last commit, new files included and ignored ones not', async () => {
  const working = await dock.call('project.changes', { project_id: projectId }, changes);
  expect(working.branch).toBe('feature');
  expect(working.base).toBe('main');
  expect(working.files).toEqual([
    { path: 'notes.md', status: 'added', additions: 2, deletions: 0 },
    { path: 'old.txt', status: 'deleted', additions: 0, deletions: 1 },
    { path: 'README.md', status: 'modified', additions: 1, deletions: 0 },
  ]);
});

test('the branch lists everything since it left the base branch, committed or not', async () => {
  const branch = await dock.call('project.changes', { project_id: projectId, mode: 'branch' }, changes);
  expect(branch.files.map((file) => `${file.status} ${file.path}`)).toEqual(['added notes.md', 'deleted old.txt', 'modified README.md', 'added src/price.ts']);
});

test('one change comes as the text before and the text after', async () => {
  const edited = await dock.call('project.change', { project_id: projectId, path: 'README.md' }, change);
  expect(edited).toEqual({ before: 'A repository for tests\n', after: 'A repository for tests\nWith one more line\n', binary: false });
  expect((await dock.call('project.change', { project_id: projectId, path: 'old.txt' }, change)).after).toBeNull();
  expect((await dock.call('project.change', { project_id: projectId, mode: 'branch', path: 'src/price.ts' }, change)).before).toBeNull();
  const outside = await dock.call('project.change', { project_id: projectId, path: '../elsewhere.txt' }, change).catch(() => 'refused');
  expect(outside).toBe('refused');
});
