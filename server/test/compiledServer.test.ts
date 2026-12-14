import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BWRAP_MODE } from '../src/agents/adapters/duckdock/bwrapRun.js';

const ENTRY = join(import.meta.dir, '../../desktop/src/server/entry.ts');
const LOOPBACK = '127.0.0.1';
const READY_WAIT_MS = 60_000;
const READY_POLL_MS = 250;
const COMPILE_MS = 120_000;
const START_MS = 90_000;
const USAGE_FAILED = 1;

const place = mkdtempSync(join(tmpdir(), 'duckdock-compiled-'));
const executable = join(place, 'duckdock-server');
const files = join(place, 'files');

beforeAll(() => {
  mkdirSync(files);
  const built = Bun.spawnSync([process.execPath, 'build', '--compile', ENTRY, '--outfile', executable], { stderr: 'pipe' });
  if (built.exitCode !== 0) throw new Error(built.stderr.toString());
}, COMPILE_MS);

afterAll(() => rmSync(place, { recursive: true, force: true }));

function freePort(): number {
  const probe = Bun.serve({ hostname: LOOPBACK, port: 0, fetch: () => new Response() });
  const { port } = probe;
  void probe.stop(true);
  if (port === undefined) throw new Error('no loopback port');
  return port;
}

const answers = async (url: string) => { try { return (await fetch(url)).ok; } catch { return false; } };

test('the server compiled into one file starts and answers, with every file it reads inside it', async () => {
  const home = mkdtempSync(join(place, 'home-'));
  const port = freePort();
  const server = Bun.spawn([executable], {
    cwd: files, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
    env: { ...process.env, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port), DUCKDOCK_WEB_DIST: files, DUCKDOCK_SERVER_FILES: files },
  });
  const deadline = Date.now() + READY_WAIT_MS;
  let healthy = false;
  while (!healthy && server.exitCode === null && Date.now() < deadline) {
    healthy = await answers(`http://${LOOPBACK}:${port}/healthz`);
    if (!healthy) await Bun.sleep(READY_POLL_MS);
  }
  server.kill();
  await server.exited;
  expect(healthy ? '' : await new Response(server.stderr).text()).toBe('');
}, START_MS);

test('the compiled server runs the sandbox runner itself, without its source beside it', () => {
  const ran = Bun.spawnSync([executable, BWRAP_MODE], { cwd: files, stderr: 'pipe', stdout: 'pipe', env: { PATH: process.env.PATH ?? '' } });
  expect(ran.exitCode).toBe(USAGE_FAILED);
  expect(ran.stderr.toString()).toContain(`usage: ${BWRAP_MODE} outer`);
});
