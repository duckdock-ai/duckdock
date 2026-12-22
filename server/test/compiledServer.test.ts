import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BWRAP_MODE } from '../src/agents/adapters/duckdock/bwrapRun.js';
import { listeningIn } from '../src/platform/listening.js';
import { runProgram, startProcess, stopProcess } from './kit/process.js';
import { scratch } from './kit/temp.js';
import { until } from './kit/wait.js';

const ENTRY = join(import.meta.dir, '../../desktop/src/server/entry.ts');
const LOOPBACK = '127.0.0.1';
const READY_WAIT_MS = 60_000;
const READY_POLL_MS = 250;
const COMPILE_MS = 120_000;
const START_MS = 90_000;
const USAGE_FAILED = 1;
const ANY_PORT = 0;

const place = scratch('compiled');
const executable = join(place, 'duckdock-server');
const files = join(place, 'files');

beforeAll(() => {
  mkdirSync(files);
  const built = runProgram([process.execPath, 'build', '--compile', ENTRY, '--outfile', executable]);
  if (built.status !== 0) throw new Error(built.stderr);
}, COMPILE_MS);

afterAll(() => rmSync(place, { recursive: true, force: true }));

const answers = async (url: string) => { try { return (await fetch(url)).ok; } catch { return false; } };

test('the server compiled into one file starts and answers, with every file it reads inside it', async () => {
  const home = mkdtempSync(join(place, 'home-'));
  const server = startProcess([executable], {
    cwd: files, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
    env: { ...process.env, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(ANY_PORT), DUCKDOCK_WEB_DIST: files, DUCKDOCK_SERVER_FILES: files },
  });
  const healthy = await until(async () => {
    if (server.exitCode !== null) return false;
    const port = listeningIn(home, server.pid);
    return port !== null && (await answers(`http://${LOOPBACK}:${port}/healthz`)) ? true : undefined;
  }, READY_WAIT_MS, 'the compiled server to answer', READY_POLL_MS).catch(() => false);
  await stopProcess(server);
  expect(healthy ? '' : await new Response(server.stderr).text()).toBe('');
}, START_MS);

test('the compiled server runs the sandbox runner itself, without its source beside it', () => {
  const ran = runProgram([executable, BWRAP_MODE], { cwd: files, env: { PATH: process.env.PATH ?? '' } });
  expect(ran.status).toBe(USAGE_FAILED);
  expect(ran.stderr).toContain(`usage: ${BWRAP_MODE} outer`);
});
