import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { addEvent, setTask } from '../src/db.js';
import { artifactsDir } from '../src/flows/browser.js';
import { startApp, type App } from './kit/app.js';
import { commitAll, git, repository } from './kit/git.js';
import { scratch } from './kit/temp.js';

const TEST_WITHIN_MS = 20_000;
const HOUR_MS = 3_600_000;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const SECRET = Buffer.from('a picture of the machine key');
const RENDER = 'renders/yard.png';
const RENDERED_AT = new Date(Date.now() - HOUR_MS);
const READ_SHOT = '/api/files/0b0c4e3a-0000-4000-8000-000000000001.png';

const idShape = z.object({ id: z.string() });
const pictureShape = z.object({ path: z.string(), src: z.string(), how: z.enum(['made', 'read']), at: z.number() });
const outputsShape = z.record(z.string(), z.object({ files: z.array(z.string()), pictures: z.array(pictureShape) }));

let dock: App;
let taskId: string;
let copy: string;
let repo: string;

beforeAll(async () => {
  dock = await startApp();
  repo = repository({ 'README.md': '# Yard\n' });
  const projectId = (await dock.call('project.create', { repo_path: repo, name: 'Yard' }, idShape)).id;
  taskId = (await dock.call('task.create', { project_id: projectId, title: 'Render the yard' }, idShape)).id;
  const root = scratch('pictures');
  copy = join(root, 'copy');
  const outside = join(root, 'outside');
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, 'key.png'), SECRET);
  git(repo, 'worktree', 'add', '-q', '-b', 'duckdock/yard', copy);
  mkdirSync(join(copy, 'renders'), { recursive: true });
  writeFileSync(join(copy, RENDER), PNG);
  utimesSync(join(copy, RENDER), RENDERED_AT, RENDERED_AT);
  writeFileSync(join(copy, 'notes.md'), 'yard notes\n');
  symlinkSync(join(outside, 'key.png'), join(copy, 'renders', 'key.png'));
  setTask(taskId, { worktree: copy, branch: 'duckdock/yard' });
  addEvent(taskId, 'tool', 'Worker', 'Read shots/heap.png', { detail: JSON.stringify({ tool: 'Read', input: { file_path: 'shots/heap.png' }, ok: true, images: [READ_SHOT] }) });
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); });

const outputs = async () => (await dock.call('task.outputs', { ids: [taskId] }, outputsShape))[taskId];

test('a task lists the pictures it made and the pictures its agents looked at, oldest first, each with an address to show it from', async () => {
  const made = await outputs();
  expect(made?.pictures.map(({ path, how }) => [path, how])).toEqual([[RENDER, 'made'], ['shots/heap.png', 'read']]);
  expect(made?.pictures[1]?.src).toBe(READ_SHOT);
  const render = made?.pictures.find((one) => one.how === 'made');
  expect(render?.src).toStartWith(`/api/tasks/${taskId}/files/renders/yard.png?v=`);
  const shown = await dock.raw(render?.src ?? '');
  expect(shown.status).toBe(200);
  expect(shown.headers.get('content-type')).toBe('image/png');
  expect(shown.headers.get('content-security-policy')).toContain('sandbox');
  expect(Buffer.from(await shown.arrayBuffer()).equals(PNG)).toBe(true);
}, TEST_WITHIN_MS);

test('a picture kept from the working copy, such as a screenshot, is one of the pictures the task made', async () => {
  writeFileSync(join(artifactsDir(taskId), 'page-yard.png'), PNG);
  const kept = (await outputs())?.pictures.find((one) => one.path === 'page-yard.png');
  expect(kept).toMatchObject({ how: 'made', src: `/api/tasks/${taskId}/artifacts/page-yard.png` });
  expect((await dock.raw(kept?.src ?? '')).headers.get('content-type')).toBe('image/png');
}, TEST_WITHIN_MS);

test('a file of the working copy is never served from outside it, through a link or from git\'s own folder', async () => {
  for (const asked of ['%2E%2E%2FREADME.md', 'renders%2F..%2F..%2Fpictures', 'renders/key.png', '.git/HEAD', '%2Egit%2Fconfig']) {
    expect((await dock.raw(`/api/tasks/${taskId}/files/${asked}`)).status).toBe(404);
  }
  expect((await dock.raw('/api/tasks/no-such-task/files/renders/yard.png')).status).toBe(404);
}, TEST_WITHIN_MS);

test('once the working copy is gone a picture of the task is read from the delivered commit', async () => {
  const before = git(repo, 'rev-parse', 'main');
  git(copy, 'rm', '-q', '--cached', 'renders/key.png');
  const after = commitAll(copy, 'Render the yard');
  git(repo, 'worktree', 'remove', '--force', copy);
  setTask(taskId, { worktree: null, delivered: JSON.stringify({ into: 'main', method: 'merge', branch: 'duckdock/yard', before, after, files: [{ path: RENDER, added: null, removed: null }, { path: 'notes.md', added: 1, removed: 0 }], cleanup: 'removed', at: Date.now() }) });
  const made = await outputs();
  const render = made?.pictures.find((one) => one.path === RENDER);
  expect(render?.how).toBe('made');
  const shown = await dock.raw(render?.src ?? '');
  expect(shown.status).toBe(200);
  expect(Buffer.from(await shown.arrayBuffer()).equals(PNG)).toBe(true);
  expect((await dock.raw(`/api/tasks/${taskId}/files/notes.md`)).headers.get('content-disposition')).toStartWith('attachment');
}, TEST_WITHIN_MS);
