import { expect, test } from 'bun:test';
import { asksConsent, quickWayOf, screenOf } from '../../web/src/shell/firstRunScreens.js';

test('the first run opens on the model until one works, then on the project, and a step the person picked stays', () => {
  expect(screenOf(null, false)).toBe('model');
  expect(screenOf(null, true)).toBe('project');
  expect(screenOf('model', true)).toBe('model');
  expect(screenOf('project', false)).toBe('project');
});

test('what the machine already has connects in one click: a sign-in, then a key in the environment, then a local server', () => {
  const offered = { account: null, found: false, env_key: '', ways: ['local', 'api_key', 'endpoint'] as const };
  expect(quickWayOf({ ...offered, ways: [...offered.ways], account: { signedIn: true } })).toBe('local');
  expect(quickWayOf({ ...offered, ways: [...offered.ways], env_key: 'ANTHROPIC_API_KEY' })).toBe('api_key');
  expect(quickWayOf({ ...offered, ways: [...offered.ways], found: true })).toBe('endpoint');
  expect(quickWayOf({ ...offered, ways: [...offered.ways] })).toBeNull();
});

test('a process file comes in quietly unless it widens rights, removes something, touches another project or is refused', () => {
  const item = { act: 'add', widens: [] as string[], shared: [] as unknown[] };
  expect(asksConsent({ items: [item], refused: null })).toBe(false);
  expect(asksConsent({ items: [{ ...item, widens: ['runs any command'] }], refused: null })).toBe(true);
  expect(asksConsent({ items: [{ ...item, act: 'remove' }], refused: null })).toBe(true);
  expect(asksConsent({ items: [{ ...item, shared: [{ id: 'p2' }] }], refused: null })).toBe(true);
  expect(asksConsent({ items: [item], refused: { message: 'no' } })).toBe(true);
});
