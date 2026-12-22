import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const SEEN_WITHIN_MS = 10_000;
const TEST_WITHIN_MS = 60_000;
const shownUi = z.object({ entry: z.string(), css: z.string().optional(), tab: z.object({ view: z.string(), position: z.string(), hidden: z.boolean() }).optional(), slots: z.array(z.string()) }).nullable();
const shown = z.object({ plugins: z.array(z.object({ id: z.string(), state: z.string(), error: z.string(), ui: shownUi.optional() })) });
const SERVER = `export default { id: 'sketch', register(api) { api.command({ name: 'sketch.ping', effect: 'read', description: 'Ping.', input: api.z.object({}), run: () => ({ ok: true }) }); } };\n`;

let dock: Instance;
beforeAll(async () => { dock = await startInstance(); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); });

function plugin(id: string, ui: Record<string, unknown>) {
  const folder = join(dock.home, 'plugins', id);
  mkdirSync(join(folder, 'ui'), { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ id, name: id, api: 1, entry: 'index.js', ui }));
  writeFileSync(join(folder, 'index.js'), SERVER.replaceAll('sketch', id));
  writeFileSync(join(folder, 'ui', 'index.js'), 'window.__DUCKDOCK_PLUGINS__?.register("sketch", () => null);\n');
  writeFileSync(join(folder, 'ui', 'style.css'), '.sketch { color: inherit; }\n');
}
const listed = async (id: string) => (await dock.get('/api/state', shown)).plugins.find((p) => p.id === id);
const status = async (path: string) => (await dock.raw(path)).status;

test('a plugin interface is served only from its ui folder and only while the plugin is on', async () => {
  plugin('sketch', { css: 'ui/style.css', tab: { view: 'sketch', title: { en: 'Sketch' }, position: 'after:board' }, slots: ['task:tab'] });
  await until(async () => ((await listed('sketch'))?.state === 'off' ? true : undefined), SEEN_WITHIN_MS, 'the plugin to be listed');
  expect((await listed('sketch'))?.ui ?? null).toBeNull();
  expect(await status('/api/plugins/sketch/ui/index.js')).toBe(404);
  await dock.call('plugin.enable', { id: 'sketch' }, z.unknown());
  const ui = (await listed('sketch'))?.ui;
  expect(ui?.entry).toMatch(/^\/api\/plugins\/sketch\/ui\/index\.js\?v=\d+$/);
  expect(ui?.tab).toMatchObject({ view: 'sketch', position: 'after:board', hidden: false });
  expect(ui?.slots).toEqual(['task:tab']);
  const script = await dock.raw('/api/plugins/sketch/ui/index.js');
  expect(script.headers.get('content-type')).toContain('text/javascript');
  expect(await status('/api/plugins/sketch/index.js')).toBe(404);
  expect(await status('/api/plugins/sketch/ui/..%2Findex.js')).toBe(404);
}, TEST_WITHIN_MS);

test('a plugin may not take a view of DuckDock or of another plugin as its own tab', async () => {
  plugin('thief', { tab: { view: 'board', title: { en: 'Board' } } });
  const refused = await until(async () => { const one = await listed('thief'); return one?.state === 'failed' ? one : undefined; }, SEEN_WITHIN_MS, 'the plugin to be refused');
  expect(refused.error).toContain('override');
}, TEST_WITHIN_MS);

test('the Code page is a built-in part: it has a tab while on and loses it when turned off', async () => {
  const code = async () => (await dock.get('/api/state', shown)).plugins.find((p) => p.id === 'duckdock.code');
  expect((await code())?.ui?.tab).toMatchObject({ view: 'code', position: 'after:memory' });
  await dock.call('plugin.disable', { id: 'duckdock.code' }, z.unknown());
  expect((await code())?.state).toBe('off');
  expect((await code())?.ui ?? null).toBeNull();
  await dock.restart();
  expect((await code())?.state).toBe('off');
  await dock.call('plugin.enable', { id: 'duckdock.code' }, z.unknown());
  expect((await code())?.ui?.tab?.view).toBe('code');
}, TEST_WITHIN_MS);
