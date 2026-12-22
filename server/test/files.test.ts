import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const folder = z.object({ entries: z.array(z.object({ name: z.string(), path: z.string(), dir: z.boolean() })) });
const fileText = z.object({ text: z.string(), lines: z.number(), binary: z.boolean() });

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n', '.gitignore': '.env\nbuilt/\n' });
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'src', 'cart.mjs'), 'export const total = 1;\n');
  writeFileSync(join(repo, '.env'), 'TOKEN=secret\n');
  symlinkSync('/etc/hosts', join(repo, 'outside'));
  mkdirSync(join(repo, '.claude', '.cc-writes'), { recursive: true });
  mkdirSync(join(repo, 'config'));
  writeFileSync(join(repo, 'config', '.env'), 'TOKEN=secret\n');
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Files' }, z.object({ id: z.string() }))).id;
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

const refused = (name: string, input: Record<string, unknown>) => dock.call(name, input, z.unknown()).then(() => 'read', () => 'refused');

test('a folder lists what git tracks or would track, folders first, and a file is read', async () => {
  const top = await dock.call('project.files', { project_id: projectId }, folder);
  const names = top.entries.map((e) => e.name);
  expect(names[0]).toBe('src');
  expect(names).toContain('README.md');
  expect(names).not.toContain('.env');
  expect(names).not.toContain('.git');
  const inner = await dock.call('project.files', { project_id: projectId, path: 'src' }, folder);
  expect(inner.entries.map((e) => e.path)).toEqual(['src/cart.mjs']);
  const read = await dock.call('project.file', { project_id: projectId, path: 'src/cart.mjs' }, fileText);
  expect(read.text).toContain('export const total');
});

test('a folder that holds nothing git would carry is not listed', async () => {
  const top = await dock.call('project.files', { project_id: projectId }, folder);
  expect(top.entries.map((e) => e.name)).not.toContain('.claude');
  expect(top.entries.map((e) => e.name)).not.toContain('config');
  mkdirSync(join(repo, '.claude', 'skills'), { recursive: true });
  writeFileSync(join(repo, '.claude', 'skills', 'SKILL.md'), 'a skill\n');
  const inner = await dock.call('project.files', { project_id: projectId, path: '.claude' }, folder);
  expect(inner.entries.map((e) => e.path)).toEqual(['.claude/skills']);
});

test('nothing outside the project, inside .git or ignored by git is read', async () => {
  expect(await refused('project.file', { project_id: projectId, path: '../outside.txt' })).toBe('refused');
  expect(await refused('project.file', { project_id: projectId, path: '.git/config' })).toBe('refused');
  expect(await refused('project.file', { project_id: projectId, path: '.env' })).toBe('refused');
  expect(await refused('project.file', { project_id: projectId, path: 'outside' })).toBe('refused');
});
