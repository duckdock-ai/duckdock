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
const plugin = `export default { id: 'estimates', register(api) {
  api.taskField({ id: 'points', name: { en: 'Points' }, type: 'number' });
  api.command({ name: 'estimates.double', effect: 'write', description: 'Double the points.', input: api.z.object({ task_id: api.z.string() }), run: ({ task_id }) => ({ doubled: task_id }) });
  api.taskAction({ id: 'double', label: 'Double the points', command: 'estimates.double' });
  api.taskBadge({ id: 'big', compute: (task) => { const props = JSON.parse(task.props || '{}'); return props['estimates.points'] > 5 ? { text: 'big', tone: 'red' } : null; } });
} };
`;
const stateShape = z.object({
  plugins: z.array(z.object({ id: z.string(), state: z.string(), tasks: z.array(z.string()) })),
  projects: z.array(z.object({ id: z.string(), properties: z.string() })),
  tasks: z.array(z.object({ id: z.string(), badges: z.array(z.object({ text: z.string(), tone: z.string() })) })),
  task_actions: z.array(z.object({ id: z.string(), label: z.string(), command: z.string(), plugin: z.string(), icon: z.string() })),
});

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Ext' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(repo, { recursive: true, force: true }); });

test('a plugin adds a task field, a task action and a badge, and they go away with it', async () => {
  const folder = join(dock.home, 'plugins', 'estimates');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ id: 'estimates', name: 'Estimates', api: 1, entry: 'index.js' }));
  writeFileSync(join(folder, 'index.js'), plugin);
  await until(async () => ((await dock.get('/api/state', stateShape)).plugins.some((p) => p.id === 'estimates') ? true : undefined), SEEN_WITHIN_MS, 'the plugin to be listed');
  await dock.call('plugin.enable', { id: 'estimates' }, z.unknown());
  const task = await dock.call('task.create', { project_id: projectId, title: 'Big one', props: { 'estimates.points': 8 } }, idShape);
  const on = await dock.get('/api/state', stateShape);
  expect(on.plugins.find((p) => p.id === 'estimates')?.tasks).toEqual(['field points', 'action double', 'badge big']);
  expect(on.projects.find((p) => p.id === projectId)?.properties).toContain('estimates.points');
  expect(on.tasks.find((t) => t.id === task.id)?.badges).toEqual([{ text: 'big', tone: 'red' }]);
  expect(on.task_actions).toEqual([{ id: 'double', label: 'Double the points', command: 'estimates.double', plugin: 'estimates', icon: '' }]);
  await dock.call('plugin.disable', { id: 'estimates' }, z.unknown());
  const off = await dock.get('/api/state', stateShape);
  expect(off.task_actions).toEqual([]);
  expect(off.tasks.find((t) => t.id === task.id)?.badges).toEqual([]);
}, TEST_WITHIN_MS);

test('a plugin that builds on another plugin does not turn on before it, and shows what it needs', async () => {
  const folder = join(dock.home, 'plugins', 'on-top');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ id: 'on-top', name: 'On top', api: 1, entry: 'index.js', requires: { plugins: ['estimates'], services: ['github'] } }));
  writeFileSync(join(folder, 'index.js'), "export default { id: 'on-top', register() {} };\n");
  const needsShape = z.object({ plugins: z.array(z.object({ id: z.string(), needs: z.array(z.object({ kind: z.string(), id: z.string(), met: z.boolean() })) })) });
  await until(async () => ((await dock.get('/api/state', needsShape)).plugins.some((p) => p.id === 'on-top') ? true : undefined), SEEN_WITHIN_MS, 'the plugin to be listed');
  await expect(dock.call('plugin.enable', { id: 'on-top' }, z.unknown())).rejects.toThrow(/estimates/);
  await dock.call('plugin.enable', { id: 'estimates' }, z.unknown());
  await dock.call('plugin.enable', { id: 'on-top' }, z.unknown());
  const needs = (await dock.get('/api/state', needsShape)).plugins.find((p) => p.id === 'on-top')?.needs;
  expect(needs).toEqual([{ kind: 'plugin', id: 'estimates', met: true }, { kind: 'connection', id: 'github', met: false }]);
}, TEST_WITHIN_MS);
