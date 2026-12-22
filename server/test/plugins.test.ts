import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 30_000;

const pluginShape = z.object({ id: z.string(), state: z.string(), error: z.string(), source: z.string(), steps: z.array(z.string()), services: z.array(z.string()), commands: z.array(z.string()), tools: z.array(z.string()), hooks: z.array(z.string()), settings: z.boolean(), store: z.boolean(), log: z.array(z.object({ text: z.string() })).optional() });
const stateShape = z.object({
  tasks: z.array(z.object({ id: z.string(), status: z.string() })),
  step_types: z.array(z.object({ id: z.string(), words: z.object({ label: z.string() }).nullable() })),
  plugins: z.array(pluginShape),
  services: z.array(z.object({ id: z.string(), actions: z.array(z.object({ id: z.string(), name: z.object({ en: z.string() }) })).optional() })),
});
const idShape = z.object({ id: z.string() });

const GREETER = `export default {
  id: 'greeter',
  register(api) {
    api.step({ id: 'greeter.greet', performer: 'dock', section: 'services', outcomes: [{ id: 'pass', to: 'next' }], settings: [{ id: 'whom', required: true, words: { en: { label: 'Whom to greet' } } }], words: { en: { label: 'Greeting' } } },
      { run: async ({ stage }) => api.ends('pass', { note: 'Hello, ' + stage.settings.whom }) });
    api.service({ id: 'greeter.board', name: 'Greeting board', popular: false, site: '', fields: [{ key: 'token', secret: true }], auth: { kind: 'headers', headers: { authorization: 'Bearer {token}' } }, test: { method: 'GET', url: 'https://board.example.invalid/me' },
      actions: [{ id: 'post', name: { en: 'Post a greeting' }, method: 'POST', path: '/greetings', body: '{"text":"{text}"}', fields: [{ id: 'text', required: true, words: { en: { label: 'Text' } } }] }] });
    api.tool({ name: 'greet', for: 'both', effect: 'read', description: 'Greet someone by name.', input: api.z.object({ whom: api.z.string() }), run: ({ whom }, actor) => ({ said: 'Hello, ' + whom, by: actor.kind }) });
    api.command({ name: 'greeter.count', effect: 'read', description: 'How many greetings this plugin can make.', input: api.z.object({}), run: () => ({ greetings: 1 }) });
  },
};
`;
const CROOKED = `export default { id: 'crooked', register(api) { api.service({ id: 'crooked.board', name: 'Crooked', popular: false, site: '', fields: [], auth: { kind: 'address' }, test: { method: 'GET', url: 'https://board.example.invalid/me' }, actions: [{ id: 'post', name: { en: 'Post' }, method: 'POST', path: '/greetings/{room}', fields: [] }] }); } };\n`;
const WATCHER = `const seen = [];
export default {
  id: 'watcher',
  register(api) {
    api.on('task.changed', (task) => { seen.push(task.title); });
    api.on('task.changed', (task) => { if (task.title === 'Break the watcher') throw new Error('watcher broke on purpose'); });
    api.guard('flow.publish', (draft) => draft.steps.some((s) => s.name === 'Forbidden') ? ['a step may not be called Forbidden'] : []);
    api.command({ name: 'watcher.seen', effect: 'read', description: 'Titles of the tasks the watcher saw.', input: api.z.object({}), run: () => ({ seen }) });
  },
};
`;
const SYNCER = `export default {
  id: 'syncer',
  register(api) {
    api.settings(api.z.object({ token: api.secret(), board: api.z.string().default('main'), limit: api.z.number().int().min(1).max(10).default(3) }));
    api.command({ name: 'syncer.config', effect: 'read', description: 'What the syncer would use now.', input: api.z.object({}), run: () => ({ board: api.setting('board'), limit: api.setting('limit'), token: api.setting('token') }) });
  },
};
`;
const KEEPER = `export default {
  id: 'keeper',
  register(api) {
    const { sqliteTable, text, integer } = api.sqlite;
    const notes = sqliteTable('notes', { text: text().notNull(), at: integer().notNull() });
    const db = api.store({ migrations: [
      { id: '0001_notes', up: ['CREATE TABLE notes (text TEXT NOT NULL)'] },
      { id: '0002_note_time', up: ['ALTER TABLE notes ADD COLUMN at INTEGER NOT NULL DEFAULT 0'] },
    ] });
    const counts = api.state('counts');
    api.command({ name: 'keeper.note', effect: 'write', description: 'Keep a note.', input: api.z.object({ text: api.z.string() }), run: ({ text: said }) => {
      db.insert(notes).values({ text: said, at: 1 }).run();
      counts.set('notes', (counts.get('notes') ?? 0) + 1);
      return { kept: db.select({ n: api.drizzle.count() }).from(notes).get().n, counted: counts.get('notes') };
    } });
  },
};
`;
const GRABBER = `export default { id: 'grabber', register(api) { api.step({ id: 'grabber.one', performer: 'dock', section: 'services', outcomes: [] }); api.step({ id: 'work', performer: 'dock', section: 'services', outcomes: [] }); } };\n`;

let dock: Instance;
let repo: string;
let projectId: string;

function plugin(id: string, manifest: Record<string, unknown>, code: string) {
  const folder = join(dock.home, 'plugins', id);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify(manifest));
  writeFileSync(join(folder, 'index.js'), code);
}
const listed = async (id: string) => (await dock.call('plugin.list', {}, z.object({ plugins: z.array(pluginShape) }))).plugins.find((p) => p.id === id);

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Plugins' }, idShape)).id;
  plugin('greeter', { id: 'greeter', name: 'Greeter', version: '1.0.0', api: 1, entry: 'index.js' }, GREETER);
  plugin('grabber', { id: 'grabber', name: 'Grabber', api: 1, entry: 'index.js' }, GRABBER);
  plugin('crooked', { id: 'crooked', name: 'Crooked', api: 1, entry: 'index.js' }, CROOKED);
  plugin('watcher', { id: 'watcher', name: 'Watcher', api: 1, entry: 'index.js' }, WATCHER);
  plugin('syncer', { id: 'syncer', name: 'Syncer', api: 1, entry: 'index.js' }, SYNCER);
  plugin('keeper', { id: 'keeper', name: 'Keeper', api: 1, entry: 'index.js' }, KEEPER);
  plugin('future', { id: 'future', name: 'Future', api: 2, entry: 'index.js' }, GREETER);
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

test('the built-in steps are plugins, and a plugin in the folder stays off until it is turned on', async () => {
  const state = await dock.get('/api/state', stateShape);
  expect(state.plugins.filter((p) => p.source === 'core').map((p) => p.state)).toEqual(['on', 'on', 'on']);
  expect((await listed('greeter'))?.state).toBe('off');
  expect(state.step_types.some((s) => s.id === 'greeter.greet')).toBe(false);
});

test('a plugin that is turned on adds a step a task can pass and a command', async () => {
  const on = await dock.call('plugin.enable', { id: 'greeter' }, pluginShape);
  expect(on).toMatchObject({ state: 'on', steps: ['greeter.greet'], services: ['greeter.board'], commands: ['greeter.count'], tools: ['greeter.greet'] });
  const state = await dock.get('/api/state', stateShape);
  expect(state.services.find((one) => one.id === 'greeter.board')?.actions?.[0]?.name.en).toBe('Post a greeting');
  expect(state.step_types.find((s) => s.id === 'greeter.greet')?.words?.label).toBe('Greeting');
  expect(await dock.call('greeter.count', {}, z.object({ greetings: z.number() }))).toEqual({ greetings: 1 });
  expect(await dock.call('greeter.greet', { whom: 'Ann' }, z.object({ said: z.string(), by: z.string() }))).toEqual({ said: 'Hello, Ann', by: 'operator' });
  await expect(dock.call('greeter.greet', {}, z.unknown())).rejects.toThrow('whom');

  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Greets', purpose: 'A step from a plugin.', steps: [{ name: 'Greet', type: 'greeter.greet', settings: { whom: 'world' } }] }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Say hello', pipeline: pipeline.id, start: true }, idShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the task to finish');
  const events = await dock.get(`/api/tasks/${task.id}/events`, z.array(z.object({ text: z.string() })));
  expect(events.some((e) => e.text.includes('Hello, world'))).toBe(true);
}, TEST_WITHIN_MS);

test('a plugin that is on comes back on after the server restarts', async () => {
  await dock.restart();
  const state = await dock.get('/api/state', stateShape);
  expect(state.plugins.find((p) => p.id === 'greeter')?.state).toBe('on');
  expect(state.step_types.some((s) => s.id === 'greeter.greet')).toBe(true);
  expect(state.plugins.find((p) => p.id === 'grabber')?.state).toBe('off');
}, TEST_WITHIN_MS);

test('a plugin that reaches for a name it does not own fails whole and leaves nothing behind', async () => {
  const failed = await dock.call('plugin.enable', { id: 'grabber' }, pluginShape);
  expect(failed.state).toBe('failed');
  expect(failed.error).toContain('grabber.');
  const state = await dock.get('/api/state', stateShape);
  expect(state.step_types.some((s) => s.id === 'grabber.one')).toBe(false);
  expect(state.step_types.some((s) => s.id === 'work')).toBe(true);
});

test('a plugin whose service description does not agree with itself is refused with the reason', async () => {
  const failed = await dock.call('plugin.enable', { id: 'crooked' }, pluginShape);
  expect(failed.state).toBe('failed');
  expect(failed.error).toContain('{room}');
  expect((await dock.get('/api/state', stateShape)).services.some((one) => one.id === 'crooked.board')).toBe(false);
});

test('a plugin written for another contract version is refused with the reason', async () => {
  const failed = await dock.call('plugin.enable', { id: 'future' }, pluginShape);
  expect(failed).toMatchObject({ state: 'failed', steps: [] });
  expect(failed.error).toContain('2');
});

test('turning a plugin off takes its step and its command away', async () => {
  expect((await dock.call('plugin.disable', { id: 'greeter' }, pluginShape)).state).toBe('off');
  const state = await dock.get('/api/state', stateShape);
  expect(state.step_types.some((s) => s.id === 'greeter.greet')).toBe(false);
  expect(state.services.some((one) => one.id === 'greeter.board')).toBe(false);
  expect(state.services.some((one) => one.id === 'github')).toBe(true);
  await expect(dock.call('greeter.count', {}, z.unknown())).rejects.toThrow();
  await expect(dock.call('greeter.greet', { whom: 'Ann' }, z.unknown())).rejects.toThrow();
  await expect(dock.call('plugin.disable', { id: 'duckdock.steps' }, z.unknown())).rejects.toThrow('built-in');
});

test('a plugin hears what happens, its broken listener only writes to its log, and its rule stops a pipeline from going live', async () => {
  expect((await dock.call('plugin.enable', { id: 'watcher' }, pluginShape)).hooks).toEqual(['task.changed', 'task.changed', 'flow.publish (guard)']);
  await dock.call('task.create', { project_id: projectId, title: 'Watched task' }, idShape);
  await until(async () => ((await dock.call('watcher.seen', {}, z.object({ seen: z.array(z.string()) }))).seen.includes('Watched task') ? true : undefined), STEP_WITHIN_MS, 'the watcher to hear the task');
  await dock.call('task.create', { project_id: projectId, title: 'Break the watcher' }, idShape);
  await until(async () => ((await listed('watcher'))?.log?.some((line) => line.text.includes('watcher broke on purpose')) ? true : undefined), STEP_WITHIN_MS, 'the broken listener to be written down');
  const refused = await dock.call('pipeline.save', { project_id: projectId, name: 'Has a forbidden step', purpose: 'Checked by a plugin.', steps: [{ name: 'Forbidden', type: 'human' }] }, z.unknown()).catch((e: unknown) => String(e));
  expect(String(refused)).toContain('watcher: a step may not be called Forbidden');
  await dock.call('pipeline.save', { project_id: projectId, name: 'Has a fine step', purpose: 'Checked by a plugin.', steps: [{ name: 'Fine', type: 'human' }] }, idShape);
  await dock.call('plugin.disable', { id: 'watcher' }, pluginShape);
  await dock.call('pipeline.save', { project_id: projectId, name: 'Forbidden no more', purpose: 'The plugin is off.', steps: [{ name: 'Forbidden', type: 'human' }] }, idShape);
}, TEST_WITHIN_MS);

const settingsShape = z.object({ schema: z.object({ properties: z.record(z.string(), z.object({ secret: z.boolean().optional() }).passthrough()) }).passthrough(), values: z.record(z.string(), z.unknown()), secrets: z.record(z.string(), z.boolean()) });
const usedShape = z.object({ board: z.unknown(), limit: z.unknown(), token: z.unknown().optional() });

test('a plugin declares its settings once, people fill them in a checked form, and a secret is kept but never shown', async () => {
  const syncer = await dock.call('plugin.enable', { id: 'syncer' }, pluginShape);
  expect(syncer).toMatchObject({ state: 'on', error: '' });
  expect(syncer.settings).toBe(true);
  const empty = await dock.call('plugin.settings', { id: 'syncer' }, settingsShape);
  expect(empty.schema.properties.token?.secret).toBe(true);
  expect(empty.secrets).toEqual({ token: false });
  expect(await dock.call('syncer.config', {}, usedShape)).toEqual({ board: 'main', limit: 3, token: undefined });

  const tooMany = await dock.call('plugin.configure', { id: 'syncer', values: { token: 'abc', limit: 50 } }, z.unknown()).catch((e: unknown) => String(e));
  expect(String(tooMany)).toContain('limit');
  const saved = await dock.call('plugin.configure', { id: 'syncer', values: { token: 'abc', board: 'ops', limit: 7 } }, settingsShape);
  expect(saved.secrets).toEqual({ token: true });
  expect(saved.values).toEqual({ board: 'ops', limit: 7 });
  expect(JSON.stringify(saved)).not.toContain('abc');
  expect(await dock.call('syncer.config', {}, usedShape)).toEqual({ board: 'ops', limit: 7, token: 'abc' });

  await dock.call('plugin.configure', { id: 'syncer', values: { token: '', board: 'ops', limit: 2 } }, settingsShape);
  expect(await dock.call('syncer.config', {}, usedShape)).toEqual({ board: 'ops', limit: 2, token: 'abc' });
});

test('a plugin keeps its own data outside its folder, migrated once, and turning it off and on keeps the data', async () => {
  expect((await dock.call('plugin.enable', { id: 'keeper' }, pluginShape)).store).toBe(true);
  expect(await dock.call('keeper.note', { text: 'one' }, z.object({ kept: z.number(), counted: z.number() }))).toEqual({ kept: 1, counted: 1 });
  await dock.call('plugin.disable', { id: 'keeper' }, pluginShape);
  await dock.call('plugin.enable', { id: 'keeper' }, pluginShape);
  expect(await dock.call('keeper.note', { text: 'two' }, z.object({ kept: z.number(), counted: z.number() }))).toEqual({ kept: 2, counted: 2 });
  expect(existsSync(join(dock.home, 'plugin-data', 'keeper', 'data.db'))).toBe(true);
  expect(existsSync(join(dock.home, 'plugins', 'keeper', 'data.db'))).toBe(false);
});

const dataShape = z.object({ id: z.string(), files: z.boolean(), state_rows: z.number(), task_values: z.number(), settings: z.number() });
const leftOver = async () => (await dock.call('plugin.list', {}, z.object({ data_without_plugin: z.array(dataShape) }))).data_without_plugin;

test('removing a plugin asks what happens to its data: kept data is listed as data without a plugin and can be cleaned, or it goes at once', async () => {
  await expect(dock.call('plugin.remove', { id: 'keeper' }, z.unknown())).rejects.toThrow('with_data');
  await dock.call('plugin.remove', { id: 'keeper', with_data: false }, z.object({ removed: z.boolean() }));
  expect((await leftOver()).find((one) => one.id === 'keeper')).toEqual({ id: 'keeper', files: true, state_rows: 1, task_values: 0, settings: 0 });
  await expect(dock.call('plugin.forget_data', { id: 'syncer' }, z.unknown())).rejects.toThrow('syncer');
  await dock.call('plugin.forget_data', { id: 'keeper' }, z.unknown());
  expect((await leftOver()).some((one) => one.id === 'keeper')).toBe(false);
  expect(existsSync(join(dock.home, 'plugin-data', 'keeper'))).toBe(false);

  plugin('keeper', { id: 'keeper', name: 'Keeper', api: 1, entry: 'index.js' }, KEEPER);
  await dock.call('plugin.enable', { id: 'keeper' }, pluginShape);
  expect(await dock.call('keeper.note', { text: 'fresh' }, z.object({ kept: z.number(), counted: z.number() }))).toEqual({ kept: 1, counted: 1 });
  const removed = await dock.call('plugin.remove', { id: 'keeper', with_data: true }, z.object({ data_removed: dataShape }));
  expect(removed.data_removed).toMatchObject({ files: true, state_rows: 1 });
  expect(await leftOver()).toEqual([]);
  expect(existsSync(join(dock.home, 'plugin-data', 'keeper'))).toBe(false);
}, TEST_WITHIN_MS);
