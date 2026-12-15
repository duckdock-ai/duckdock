import { afterAll, beforeAll, expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RunsAt } from '../src/agents/adapters/types.js';
import { savePlace } from '../src/db.js';
import { gitPlacesOf } from '../src/flows/gitPlaces.js';
import { ensureWorktree } from '../src/platform/git.js';
import { runBounded } from '../src/platform/shell.js';
import { dockerPlace, instanceMark, reconcileContainers } from '../src/places/docker.js';
import type { Entered, Entering, PlaceRef } from '../src/places/place.js';

const IMAGE = 'oven/bun:1.3';
const dockerHere = spawnSync('docker', ['image', 'inspect', IMAGE], { stdio: 'ignore' }).status === 0;
const DOCKER_TEST_MS = 240_000;
const RUN_MS = 60_000;
const root = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-docker-')));
const repo = join(root, 'repo');
const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
let place: PlaceRef;
let worktree = '';
let branch = '';
const opened: Entered[] = [];
const taskId = `conformance${Date.now()}`;
const allowed: string[] = [];

beforeAll(async () => {
  if (!dockerHere) return;
  execFileSync('mkdir', ['-p', repo]);
  git('init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'README.md'), 'x\n');
  git('add', '-A');
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'start');
  const made = await ensureWorktree({ id: 'p', repo_path: repo, base_branch: 'main' }, { id: taskId, title: 'Docker conformance', worktree: null, branch: null, delivered: '' });
  worktree = made.worktree;
  branch = made.branch;
  const row = savePlace({ name: `conformance ${taskId}`, kind: 'docker', settings: JSON.stringify({ image: IMAGE, network: 'proxy', env_names: [], extra_mounts: [] }), lifetime: 'task', idle_minutes: 30 });
  place = { id: row.id, name: row.name, kind: row.kind, settings: row.settings };
}, DOCKER_TEST_MS);
afterAll(async () => {
  for (const one of opened) one.close();
  if (dockerHere) await dockerPlace.release(taskId);
  rmSync(root, { recursive: true, force: true });
});

const entering = (readOnly: boolean): Entering => ({
  taskId, worktree, readOnly,
  git: () => { const store = join(repo, '.git'); return { store, ...gitPlacesOf(worktree, store, branch) }; },
  check: async (host) => { allowed.push(host); return { allow: host === 'allowed.example' }; },
});
async function enter(readOnly = false): Promise<Entered> {
  const one = await (await dockerPlace.open(place)).enter(entering(readOnly));
  opened.push(one);
  return one;
}
async function inside(at: RunsAt, command: string, env: Record<string, string> = {}) {
  const run = at.through({ file: '/bin/sh', args: ['-c', command] }, { interactive: false, env: Object.keys(env), cwd: worktree });
  const ran = await runBounded(run.file, run.args, { cwd: worktree, env: { ...process.env, ...env }, timeoutMs: RUN_MS });
  return { code: ran.code, out: ran.stdout.trim(), args: run.args };
}

test.skipIf(!dockerHere)('a command runs in the working folder of the task and its exit code comes back', async () => {
  const { at } = await enter();
  expect(await inside(at, `pwd; exit 3`)).toMatchObject({ code: 3, out: worktree });
}, DOCKER_TEST_MS);

test.skipIf(!dockerHere)('a value given to the place travels in the environment, never in the command line', async () => {
  const { at } = await enter();
  const ran = await inside(at, 'printenv RUN_SECRET', { RUN_SECRET: 'not-in-argv' });
  expect(ran.out).toBe('not-in-argv');
  expect(ran.args.join(' ')).not.toContain('not-in-argv');
}, DOCKER_TEST_MS);

test.skipIf(!dockerHere)('a reversed port reaches the host server and any other host port stays closed', async () => {
  const host = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('from the host') });
  const other = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('must stay closed') });
  try {
    const { at } = await enter();
    await at.reverse(host.port ?? 0);
    expect((await inside(at, `bun -e "console.log(await (await fetch('http://127.0.0.1:${host.port}/')).text())"`)).out).toBe('from the host');
    expect((await inside(at, `bun -e "await fetch('http://127.0.0.1:${other.port}/').then(() => console.log('open'), () => console.log('closed'))"`)).out).toBe('closed');
  } finally { void host.stop(true); void other.stop(true); }
}, DOCKER_TEST_MS);

test.skipIf(!dockerHere)('the container has no network but the proxy of the project hosts, which asks the guard', async () => {
  const { at, env } = await enter();
  const direct = await inside(at, `bun -e "await fetch('http://example.org/').then(() => console.log('reached'), () => console.log('refused'))"`);
  expect(direct.out).toBe('refused');
  expect(env.HTTPS_PROXY).toStartWith('http://127.0.0.1:');
  await inside(at, `bun -e "await fetch('http://denied.example/').catch(() => undefined)"`, env);
  expect(allowed).toContain('denied.example:80');
}, DOCKER_TEST_MS);

test.skipIf(!dockerHere)('a writing run writes the working copy but not the hooks; a read-only run writes neither, and the place says it was recreated', async () => {
  const writing = await enter();
  expect((await inside(writing.at, 'touch made.txt && echo ok')).out).toBe('ok');
  expect((await inside(writing.at, `touch ${join(repo, '.git', 'hooks', 'pre-commit')} 2>/dev/null && echo wrote || echo refused`)).out).toBe('refused');
  const reading = await enter(true);
  expect(reading.recreated).toBe(true);
  expect((await inside(reading.at, 'touch other.txt 2>/dev/null && echo wrote || echo refused')).out).toBe('refused');
}, DOCKER_TEST_MS);

test.skipIf(!dockerHere)('release removes the container, and reconcile removes only containers of this DuckDock whose task is over', async () => {
  await enter();
  const listed = () => execFileSync('docker', ['ps', '-a', '--filter', `label=duckdock.instance=${instanceMark()}`, '--format', '{{.Names}}'], { encoding: 'utf8' });
  expect(listed()).toContain(taskId);
  await reconcileContainers((id) => id === taskId);
  expect(listed()).toContain(taskId);
  await reconcileContainers(() => false);
  expect(listed()).not.toContain(taskId);
}, DOCKER_TEST_MS);
