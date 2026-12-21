import { afterAll, afterEach, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Engine } from '../src/local/engine.js';
import { runtimesDir } from '../src/local/localHome.js';
import { RESTART_FIRST_MS, serverView, startEngineServer, stopEngineServer } from '../src/local/server.js';
import { until } from './instance.js';

const ENGINE_SCRIPT = `
const [mode, pids] = [process.argv[2], process.argv[3]];
const port = Number(process.argv[process.argv.indexOf('--port') + 1]);
await Bun.write(pids + '/' + process.pid, '');
if (mode === 'signal') process.kill(process.pid, 'SIGKILL');
Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response('{}') });
`;
const QUICK_MS = 4_000;
const STALE_RESTART_MS = RESTART_FIRST_MS * 3;

const root = mkdtempSync(join(tmpdir(), 'duckdock-engine-'));
afterEach(async () => { await stopEngineServer(); });
afterAll(() => {
  for (const pid of startedPids()) { try { process.kill(pid, 'SIGKILL'); } catch { continue; } }
  rmSync(root, { recursive: true, force: true });
});

const pidsFolder = join(root, 'pids');
const startedPids = () => { try { return readdirSync(pidsFolder).map(Number); } catch { return []; } };
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const BOOT_ROUNDS = 5;

function fakeEngine(mode: 'serve' | 'signal'): Engine {
  const folder = mkdtempSync(join(root, `${mode}-`));
  writeFileSync(join(root, 'engine.ts'), ENGINE_SCRIPT);
  Bun.spawnSync(['mkdir', '-p', pidsFolder]);
  const binary = join(folder, 'llama-server');
  writeFileSync(binary, `#!/bin/sh\nexec "${process.execPath}" "${join(root, 'engine.ts')}" ${mode} "${pidsFolder}" "$@"\n`);
  chmodSync(binary, 0o755);
  return { tag: 'b1', backend: 'cpu', folder, binary, version: 'b1' };
}

const recordedPid = () => Number((JSON.parse(readFileSync(join(runtimesDir(), 'server.json'), 'utf8')) as { pid: number }).pid);

test('an engine killed by a signal while starting fails at once instead of waiting out the start time', async () => {
  const view = await startEngineServer(fakeEngine('signal'));
  expect(view.status).toBe('failed');
  expect(view.error).toContain('stopped');
}, QUICK_MS);

test('a restart after a crash gives up when the engine was stopped and started again meanwhile, so one engine runs', async () => {
  const engine = fakeEngine('serve');
  expect((await startEngineServer(engine)).status).toBe('running');
  process.kill(recordedPid(), 'SIGKILL');
  await until(async () => (serverView().status === 'starting' && serverView().restarts === 1 ? true : undefined), QUICK_MS, 'the restart after the crash');
  await stopEngineServer();
  expect((await startEngineServer(engine)).status).toBe('running');
  await Bun.sleep(STALE_RESTART_MS);
  expect(startedPids().filter(alive)).toEqual([recordedPid()]);
  expect(serverView().status).toBe('running');
}, STALE_RESTART_MS + QUICK_MS * 2);

test('an engine that dies the moment it is launched fails the start, and stopping after it returns', async () => {
  const folder = mkdtempSync(join(root, 'instant-'));
  const binary = join(folder, 'llama-server');
  writeFileSync(binary, '#!/bin/sh\nkill -9 $$\n');
  chmodSync(binary, 0o755);
  const engine: Engine = { tag: 'b1', backend: 'cpu', folder, binary, version: 'b1' };
  for (let round = 0; round < BOOT_ROUNDS; round += 1) {
    const view = await startEngineServer(engine);
    expect(view.status).toBe('failed');
    expect(view.error).toContain('stopped');
    await stopEngineServer();
  }
}, QUICK_MS);
