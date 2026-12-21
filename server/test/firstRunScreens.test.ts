import { expect, test } from 'bun:test';
import { onePerVendor, quickWayOf, reachedOf, screenOf } from '../../web/src/shell/firstRunScreens.js';
import { asksConsent } from '../../web/src/projects/projectStart.js';

test('the first run opens on the introduction until a model works, then on the project, and a step the person picked stays', () => {
  expect(screenOf(null, false)).toBe('welcome');
  expect(screenOf(null, true)).toBe('project');
  expect(screenOf('model', true)).toBe('model');
  expect(screenOf('project', false)).toBe('project');
});

test('the progress lets the person go back to every step they passed and to what is already done', () => {
  expect(reachedOf('welcome', false, false)).toEqual(['welcome']);
  expect(reachedOf('project', false, false)).toEqual(['welcome', 'model', 'project']);
  expect(reachedOf('welcome', true, true)).toEqual(['welcome', 'model', 'project']);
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

test('what the machine has shows one entry per provider, and the other way of the same one stays under other ways', () => {
  const found = [{ id: 'claude', icon: 'claude' }, { id: 'ollama', icon: 'ollama' }, { id: 'ollama-openai', icon: 'ollama' }, { id: 'vllm' }];
  expect(onePerVendor(found).map((one) => one.id)).toEqual(['claude', 'ollama', 'vllm']);
});
