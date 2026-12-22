import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const SEEN_WITHIN_MS = 10_000;
const TEST_WITHIN_MS = 60_000;
const shown = z.object({ plugins: z.array(z.object({ id: z.string(), state: z.string() })) });
const speaker = (word: string) => `export default { id: 'dropped', register(api) { api.command({ name: 'dropped.say', effect: 'read', description: 'Say the word.', input: api.z.object({}), run: () => ({ word: '${word}' }) }); } };\n`;

let dock: Instance;

beforeAll(async () => { dock = await startInstance(); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); });

const stateOf = async (id: string) => (await dock.get('/api/state', shown)).plugins.find((p) => p.id === id)?.state;

test('a plugin folder dropped into the plugins folder shows up at once, and a plugin that is on reloads when its code changes', async () => {
  const folder = join(dock.home, 'plugins', 'dropped');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ id: 'dropped', name: 'Dropped', api: 1, entry: 'index.js' }));
  writeFileSync(join(folder, 'index.js'), speaker('first'));
  await until(async () => ((await stateOf('dropped')) === 'off' ? true : undefined), SEEN_WITHIN_MS, 'the dropped plugin to be listed');
  await dock.call('plugin.enable', { id: 'dropped' }, z.unknown());
  expect(await dock.call('dropped.say', {}, z.object({ word: z.string() }))).toEqual({ word: 'first' });
  writeFileSync(join(folder, 'index.js'), speaker('second'));
  await until(async () => ((await dock.call('dropped.say', {}, z.object({ word: z.string() }))).word === 'second' ? true : undefined), SEEN_WITHIN_MS, 'the plugin to reload');
}, TEST_WITHIN_MS);
