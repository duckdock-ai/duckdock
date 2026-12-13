import { afterAll, beforeAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { startInstance, type Instance } from './instance.js';

const TEST_WITHIN_MS = 60_000;
const stateShape = z.object({ theme: z.string() });
const settingShape = z.array(z.object({ key: z.string(), value: z.string() }));

let dock: Instance;

beforeAll(async () => {
  dock = await startInstance();
}, TEST_WITHIN_MS);

afterAll(async () => {
  await dock.stop();
});

test('a fresh DuckDock follows the system theme and keeps a theme someone chose', async () => {
  expect((await dock.get('/api/state', stateShape)).theme).toBe('system');
  expect((await dock.call('config.get', { key: 'theme' }, settingShape))[0]?.value).toBe('system');
  await dock.call('config.set', { key: 'theme', value: 'light' }, z.unknown());
  expect((await dock.get('/api/state', stateShape)).theme).toBe('light');
}, TEST_WITHIN_MS);
