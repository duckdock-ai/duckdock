import { afterAll, beforeAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const files = {
  '.claude-plugin/marketplace.json': JSON.stringify({
    name: 'team-tools', owner: { name: 'Team' },
    plugins: [
      { name: 'reviewer', source: './plugins/reviewer' },
      { name: 'pstack', source: './plugins/pstack', description: 'Playbooks' },
      { name: 'from-npm', source: { source: 'npm', package: 'x' }, description: 'Elsewhere' },
      { name: 'builder', source: './plugins/builder', description: 'Needs a build' },
    ],
  }),
  'plugins/reviewer/.claude-plugin/plugin.json': JSON.stringify({ name: 'reviewer', version: '1.0.0', description: 'Reviews code', userConfig: { API_KEY: { type: 'string', title: 'API key', sensitive: true, required: true }, REGION: { type: 'string', options: ['eu', 'us'] } } }),
  'plugins/reviewer/skills/tidy/SKILL.md': '---\nname: tidy\ndescription: Tidy imports\n---\n',
  'plugins/reviewer/hooks/hooks.json': JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: './check.sh' }] }] } }),
  'plugins/pstack/.cursor-plugin/plugin.json': JSON.stringify({ name: 'pstack', description: 'Playbooks' }),
  'plugins/pstack/skills/ship/SKILL.md': '---\nname: ship\ndescription: Ship a change\n---\n',
  'plugins/pstack/rules/style.mdc': 'Write short.',
  'plugins/builder/.claude-plugin/plugin.json': JSON.stringify({ name: 'builder' }),
  'plugins/builder/skills/go/SKILL.md': '---\nname: go\ndescription: Go\n---\n',
  'plugins/builder/hooks/hooks.json': JSON.stringify({ hooks: { Notification: [{ hooks: [{ type: 'command', command: 'echo note' }] }], SessionStart: [{ hooks: [{ type: 'command', command: 'echo hi' }] }] } }),
  'plugins/builder/package.json': JSON.stringify({ name: 'builder', private: true, main: 'dist/index.js', scripts: { build: 'node -e "require(\'fs\').mkdirSync(\'dist\',{recursive:true});require(\'fs\').writeFileSync(\'dist/index.js\',\'\')"' } }),
};

let dock: Instance;
let market: string;
let projectId: string;
let repo: string;

beforeAll(async () => {
  dock = await startInstance();
  market = repository({ 'README.md': 'tools\n' });
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(market, path)), { recursive: true }); writeFileSync(join(market, path), text); }
  git(market, 'add', '-A');
  git(market, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Plugins');
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Std' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(market, { recursive: true, force: true }); rmSync(repo, { recursive: true, force: true }); });

test('a marketplace is added, its plugins are looked at, installed in their own format and turned on for a project', async () => {
  const added = await dock.call('marketplace.add', { source: market }, z.object({ name: z.string(), owner: z.string(), plugins: z.number() }));
  expect(added).toEqual({ name: 'team-tools', owner: 'Team', plugins: 4 });
  const offered = await dock.call('marketplace.plugins', {}, z.array(z.object({ name: z.string(), description: z.string(), supported: z.boolean(), installed: z.boolean() })));
  expect(offered.map((one) => [one.name, one.supported, one.description])).toEqual([['reviewer', true, 'Reviews code'], ['pstack', true, 'Playbooks'], ['from-npm', false, 'Elsewhere'], ['builder', true, 'Needs a build']]);
  const looked = await dock.call('standard.inspect', { marketplace: 'team-tools', plugin: 'reviewer' }, z.object({ runsCode: z.boolean(), hooks: z.array(z.object({ command: z.string() })) }));
  expect(looked.runsCode).toBe(true);
  const pstack = await dock.call('standard.install', { marketplace: 'team-tools', plugin: 'pstack' }, z.object({ id: z.string(), version: z.string(), dialect: z.string(), skipped: z.array(z.string()) }));
  expect(pstack.id).toBe('pstack@team-tools');
  expect(pstack.dialect).toBe('cursor');
  expect(pstack.skipped).toEqual(['rules/*.mdc']);
  expect(pstack.version).toHaveLength(12);
  await dock.call('standard.enable', { id: 'pstack@team-tools', project_id: projectId }, z.unknown());
  const listed = await dock.call('standard.list', {}, z.array(z.object({ id: z.string(), path: z.string(), enabled: z.boolean(), projects: z.union([z.string(), z.array(z.string())]) })));
  const one = listed.find((p) => p.id === 'pstack@team-tools');
  expect(one?.enabled).toBe(true);
  expect(one?.projects).toEqual([projectId]);
  expect(JSON.parse(readFileSync(join(one?.path ?? '', '.claude-plugin', 'plugin.json'), 'utf8')).skills).toEqual(['./skills/ship']);
  await expect(dock.call('standard.install', { marketplace: 'team-tools', plugin: 'from-npm' }, z.unknown())).rejects.toThrow(/npm/);
  await dock.call('standard.remove', { id: 'pstack@team-tools' }, z.unknown());
  expect(existsSync(one?.path ?? '')).toBe(false);
}, TEST_WITHIN_MS);

test('a plugin that asks for settings says what is missing and keeps its secret', async () => {
  await dock.call('standard.install', { marketplace: 'team-tools', plugin: 'reviewer' }, z.unknown());
  const listShape = z.array(z.object({ id: z.string(), missing: z.array(z.string()), secretsSet: z.array(z.string()), settings: z.record(z.string(), z.unknown()) }));
  const before = (await dock.call('standard.list', {}, listShape)).find((one) => one.id === 'reviewer@team-tools');
  expect(before?.missing).toEqual(['API_KEY']);
  await dock.call('standard.configure', { id: 'reviewer@team-tools', values: { API_KEY: 'sk-test', REGION: 'us' } }, z.unknown());
  const after = (await dock.call('standard.list', {}, listShape)).find((one) => one.id === 'reviewer@team-tools');
  expect(after?.missing).toEqual([]);
  expect(after?.secretsSet).toEqual(['API_KEY']);
  expect(after?.settings).toEqual({ REGION: 'us' });
  await dock.call('standard.configure', { id: 'reviewer@team-tools', values: { REGION: 'eu' } }, z.unknown());
  const kept = (await dock.call('standard.list', {}, listShape)).find((one) => one.id === 'reviewer@team-tools');
  expect(kept?.secretsSet).toEqual(['API_KEY']);
}, TEST_WITHIN_MS);

const zipped = (files: Record<string, string>): Uint8Array<ArrayBuffer> => {
  const folder = mkdtempSync(join(tmpdir(), 'zip-src-'));
  for (const [path, body] of Object.entries(files)) { mkdirSync(dirname(join(folder, path)), { recursive: true }); writeFileSync(join(folder, path), body); }
  const out = join(folder, 'out.zip');
  const made = spawnSync('zip', ['-q', '-r', out, '.', '-x', 'out.zip'], { cwd: folder });
  if (made.status !== 0) throw new Error('zip failed');
  const bytes = new Uint8Array(readFileSync(out));
  rmSync(folder, { recursive: true, force: true });
  return bytes;
};

test('a skill file, a skill archive and a plugin archive install as uploaded plugins', async () => {
  const installedShape = z.object({ id: z.string(), skills: z.array(z.object({ name: z.string() })) });
  const md = await dock.upload(projectId, 'SKILL.md', new TextEncoder().encode('---\nname: Write Tests\ndescription: Write tests first\n---\nRed, green, refactor.\n'));
  expect(await dock.call('standard.upload', { project_id: projectId, file: md }, installedShape)).toMatchObject({ id: 'write-tests@uploaded', skills: [{ name: 'Write Tests' }] });
  const skill = await dock.upload(projectId, 'review.skill', zipped({ 'review/SKILL.md': '---\nname: review\ndescription: Review a change\n---\n', 'review/checklist.md': 'Look.' }));
  expect(await dock.call('standard.upload', { project_id: projectId, file: skill }, installedShape)).toMatchObject({ id: 'review@uploaded', skills: [{ name: 'review' }] });
  const plugin = await dock.upload(projectId, 'kit.plugin', zipped({ 'kit/.cursor-plugin/plugin.json': JSON.stringify({ name: 'kit' }), 'kit/skills/ship/SKILL.md': '---\nname: ship\ndescription: Ship\n---\n' }));
  expect(await dock.call('standard.upload', { project_id: projectId, file: plugin }, installedShape)).toMatchObject({ id: 'kit@uploaded', skills: [{ name: 'ship' }] });
  const junk = await dock.upload(projectId, 'notes.txt', new TextEncoder().encode('hello'));
  await expect(dock.call('standard.upload', { project_id: projectId, file: junk }, z.unknown())).rejects.toThrow('neither a plugin nor a skill');
}, TEST_WITHIN_MS);

test('a plugin that needs its own build says so, says where each part works, and builds in its folder when asked', async () => {
  const shape = z.object({ id: z.string(), build: z.object({ missing: z.array(z.string()), steps: z.array(z.string()) }).nullable(), reach: z.array(z.object({ part: z.string(), runtimes: z.array(z.string()), event: z.string().optional() })) });
  const got = await dock.call('standard.install', { marketplace: 'team-tools', plugin: 'builder' }, shape);
  expect(got.build).toEqual({ missing: ['build'], steps: ['npm install', 'npm run build'] });
  expect(got.reach).toEqual([
    { part: 'skills', runtimes: ['claude-code', 'duckdock', 'codex'] },
    { part: 'hooks', runtimes: ['claude-code', 'duckdock', 'codex'] },
    { part: 'hooks', runtimes: ['claude-code'], event: 'Notification' },
  ]);
  const ran = await dock.call('standard.prepare', { id: 'builder@team-tools' }, z.object({ ok: z.boolean(), steps: z.array(z.object({ command: z.string(), ok: z.boolean() })) }));
  expect(ran.ok).toBe(true);
  expect(ran.steps.map((one) => [one.command, one.ok])).toEqual([['npm install', true], ['npm run build', true]]);
  const after = (await dock.call('standard.list', {}, z.array(shape))).find((one) => one.id === 'builder@team-tools');
  expect(after?.build).toBeNull();
}, TEST_WITHIN_MS);
