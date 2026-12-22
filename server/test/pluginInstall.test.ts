import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { git } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 60_000;
const SHA_CHARS = 40;
const shown = z.object({ id: z.string(), state: z.string(), error: z.string(), version: z.string(), commands: z.array(z.string()) });
const answer = z.object({ says: z.string() });
const stateShape = z.object({ plugin_sources: z.record(z.string(), z.object({ from: z.string(), ref: z.string(), sha: z.string(), linked: z.boolean() })) });

const code = (id: string, says: string) => `export default { id: '${id}', register(api) { api.command({ name: '${id}.say', effect: 'read', description: 'Says a word.', input: api.z.object({}), run: () => ({ says: '${says}' }) }); } };\n`;
const manifest = (id: string, version: string) => JSON.stringify({ id, name: id, version, api: 1, entry: 'index.js' });

let dock: Instance;
let work: string;

function folder(name: string, id: string, version: string, says: string): string {
  const at = join(work, name);
  mkdirSync(at, { recursive: true });
  writeFileSync(join(at, 'plugin.json'), manifest(id, version));
  writeFileSync(join(at, 'index.js'), code(id, says));
  return at;
}
function commit(at: string, message: string): string {
  git(at, 'add', '-A');
  git(at, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', message);
  return git(at, 'rev-parse', 'HEAD');
}
const say = (id: string) => dock.call(`${id}.say`, {}, answer);

beforeAll(async () => {
  dock = await startInstance();
  work = mkdtempSync(join(tmpdir(), 'duckdock-plugin-sources-'));
});
afterAll(async () => {
  await dock.stop();
  rmSync(work, { recursive: true, force: true });
});

test('a plugin installed from a folder is copied, stays off, and is read again after its code changes', async () => {
  const from = folder('copied', 'copied', '1.0.0', 'one');
  expect((await dock.call('plugin.install', { source: from }, shown)).state).toBe('off');
  expect(existsSync(join(dock.home, 'plugins', 'copied', 'index.js'))).toBe(true);
  await expect(dock.call('plugin.install', { source: from }, shown)).rejects.toThrow('already');
  await dock.call('plugin.enable', { id: 'copied' }, shown);
  expect((await say('copied')).says).toBe('one');
  writeFileSync(join(dock.home, 'plugins', 'copied', 'index.js'), code('copied', 'two'));
  await dock.call('plugin.reload', { id: 'copied' }, shown);
  expect((await say('copied')).says).toBe('two');
}, TEST_WITHIN_MS);

test('a linked plugin follows its own folder and removing it leaves that folder alone', async () => {
  const from = folder('linked', 'linked', '1.0.0', 'first');
  await dock.call('plugin.install', { source: from, link: true }, shown);
  await dock.call('plugin.enable', { id: 'linked' }, shown);
  writeFileSync(join(from, 'index.js'), code('linked', 'second'));
  await dock.call('plugin.reload', { id: 'linked' }, shown);
  expect((await say('linked')).says).toBe('second');
  await dock.call('plugin.remove', { id: 'linked', with_data: false }, z.object({ removed: z.boolean() }));
  await expect(say('linked')).rejects.toThrow();
  expect(existsSync(join(from, 'index.js'))).toBe(true);
  expect(existsSync(join(dock.home, 'plugins', 'linked'))).toBe(false);
}, TEST_WITHIN_MS);

test('a plugin from git moves to the newest commit, and a version that does not load is rolled back', async () => {
  const origin = folder('origin', 'fromgit', '1.0.0', 'v1');
  git(origin, 'init', '-q', '-b', 'main');
  const first = commit(origin, 'One');
  const address = `file://${origin}`;
  await dock.call('plugin.install', { source: address }, shown);
  await dock.call('plugin.enable', { id: 'fromgit' }, shown);
  expect((await say('fromgit')).says).toBe('v1');
  expect((await dock.get('/api/state', stateShape)).plugin_sources.fromgit).toMatchObject({ from: address, sha: first, linked: false });

  writeFileSync(join(origin, 'plugin.json'), manifest('fromgit', '2.0.0'));
  writeFileSync(join(origin, 'index.js'), code('fromgit', 'v2'));
  const second = commit(origin, 'Two');
  const moved = await dock.call('plugin.update', { id: 'fromgit' }, shown.extend({ from: z.string(), to: z.string() }));
  expect(moved).toMatchObject({ state: 'on', version: '2.0.0', from: first, to: second });
  expect((await say('fromgit')).says).toBe('v2');

  writeFileSync(join(origin, 'index.js'), "export default { id: 'fromgit', register() { throw new Error('broken on purpose'); } };\n");
  commit(origin, 'Broken');
  await expect(dock.call('plugin.update', { id: 'fromgit' }, shown)).rejects.toThrow('broken on purpose');
  expect((await say('fromgit')).says).toBe('v2');
  expect((await dock.get('/api/state', stateShape)).plugin_sources.fromgit?.sha).toBe(second);
}, TEST_WITHIN_MS);

test('a plugin pinned to a commit moves only when a new one is named', async () => {
  const origin = folder('pinned-origin', 'pinned', '1.0.0', 'old');
  git(origin, 'init', '-q', '-b', 'main');
  const first = commit(origin, 'One');
  writeFileSync(join(origin, 'index.js'), code('pinned', 'new'));
  const second = commit(origin, 'Two');
  expect(first).toHaveLength(SHA_CHARS);
  await dock.call('plugin.install', { source: `file://${origin}`, ref: first }, shown);
  await dock.call('plugin.enable', { id: 'pinned' }, shown);
  expect((await say('pinned')).says).toBe('old');
  await expect(dock.call('plugin.update', { id: 'pinned' }, shown)).rejects.toThrow('pinned');
  await dock.call('plugin.update', { id: 'pinned', ref: second }, shown);
  expect((await say('pinned')).says).toBe('new');
}, TEST_WITHIN_MS);

test('a folder can be tried without installing it', async () => {
  const good = folder('tried', 'tried', '0.1.0', 'x');
  expect(await dock.call('plugin.check', { path: good }, z.object({ ok: z.boolean(), commands: z.array(z.string()) }))).toEqual({ ok: true, commands: ['tried.say'] });
  await expect(say('tried')).rejects.toThrow();
  expect(existsSync(join(dock.home, 'plugins', 'tried'))).toBe(false);
  const bad = join(work, 'empty');
  mkdirSync(bad);
  await expect(dock.call('plugin.check', { path: bad }, z.unknown())).rejects.toThrow('plugin.json');
}, TEST_WITHIN_MS);
