import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const SEEN_WITHIN_MS = 10_000;
const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const sizes = (version: number) => `export default { id: 'sizes', register(api) {
  api.taskField(${version === 1
    ? "{ id: 'size', name: 'Size', type: 'number', schema: api.z.number().int().max(10) }"
    : "{ id: 'size', name: 'Size', type: 'number', schema: api.z.number().int().max(100), version: 2, migrate: (value) => value * 10 }"});
  api.guard('task.change', (change) => {
    if (change.patch.title === 'forbidden') return { refuse: 'that title is not allowed' };
    if (change.patch.title === 'theirs') return { fields: { 'other.size': 1 } };
    if (change.patch.title === 'later') return Promise.resolve(undefined);
    if (change.patch.title === 'grow') return { fields: { 'sizes.size': 9 } };
    return undefined;
  });
  api.command({ name: 'sizes.grow', effect: 'write', description: 'Grow the size.', input: api.z.object({ task_id: api.z.string(), to: api.z.number() }), run: ({ task_id, to }) => { api.setTaskField(task_id, 'size', to); return { grown: to }; } });
} };
`;
const taskShape = z.object({ id: z.string(), props: z.string(), fields_off: z.array(z.object({ key: z.string(), value: z.string() })) });
const stateShape = z.object({ plugins: z.array(z.object({ id: z.string() })), tasks: z.array(taskShape) });

let dock: Instance;
let repo: string;
let projectId: string;
let folder: string;

const taskOf = async (id: string) => {
  const task = (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
  if (!task) throw new Error(`task ${id} is not in the state`);
  return { props: z.record(z.string(), z.unknown()).parse(JSON.parse(task.props)), off: task.fields_off };
};

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Fields' }, idShape)).id;
  folder = join(dock.home, 'plugins', 'sizes');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ id: 'sizes', name: 'Sizes', api: 1, entry: 'index.js' }));
  writeFileSync(join(folder, 'index.js'), sizes(1));
  await until(async () => ((await dock.get('/api/state', stateShape)).plugins.some((p) => p.id === 'sizes') ? true : undefined), SEEN_WITHIN_MS, 'the plugin to be listed');
  await dock.call('plugin.enable', { id: 'sizes' }, z.unknown());
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(repo, { recursive: true, force: true }); });

test('a plugin field is checked by its schema, kept apart from the task properties and written by its plugin', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Sized', props: { 'sizes.size': 3 } }, idShape);
  expect((await taskOf(task.id)).props['sizes.size']).toBe(3);
  await expect(dock.call('task.update', { id: task.id, props: { 'sizes.size': 50 } }, z.unknown())).rejects.toThrow(/Size/);
  await dock.call('task.update', { id: task.id, props: { priority: 'high' } }, z.unknown());
  expect((await taskOf(task.id)).props).toMatchObject({ priority: 'high', 'sizes.size': 3 });
  await dock.call('sizes.grow', { task_id: task.id, to: 4 }, z.unknown());
  expect((await taskOf(task.id)).props['sizes.size']).toBe(4);
}, TEST_WITHIN_MS);

test('a turned-off plugin keeps its values, and a newer version migrates them', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Kept', props: { 'sizes.size': 2 } }, idShape);
  await dock.call('plugin.disable', { id: 'sizes' }, z.unknown());
  const off = await taskOf(task.id);
  expect(off.props['sizes.size']).toBeUndefined();
  expect(off.off).toEqual([{ key: 'sizes.size', value: '2' }]);
  await dock.call('task.update', { id: task.id, props: { priority: 'urgent' } }, z.unknown());
  writeFileSync(join(folder, 'index.js'), sizes(2));
  await dock.call('plugin.enable', { id: 'sizes' }, z.unknown());
  expect((await taskOf(task.id)).props).toMatchObject({ priority: 'urgent', 'sizes.size': 20 });
}, TEST_WITHIN_MS);

test('a task.change guard runs inside the write: it refuses, sets its own fields, and cannot wait or touch others', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Guarded', props: { 'sizes.size': 1 } }, idShape);
  await dock.call('task.update', { id: task.id, title: 'grow' }, z.unknown());
  expect((await taskOf(task.id)).props['sizes.size']).toBe(9);
  await expect(dock.call('task.update', { id: task.id, title: 'forbidden', props: { 'sizes.size': 2 } }, z.unknown())).rejects.toThrow(/sizes: that title is not allowed/);
  expect((await taskOf(task.id)).props['sizes.size']).toBe(9);
  await expect(dock.call('task.update', { id: task.id, title: 'theirs' }, z.unknown())).rejects.toThrow(/only its own fields/);
  await expect(dock.call('task.update', { id: task.id, title: 'later' }, z.unknown())).rejects.toThrow(/cannot wait/);
}, TEST_WITHIN_MS);
