import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PORT_TAKEN_EXIT, listeningIn } from '../src/platform/listening.js';
import { fakePrograms, startProcess } from './kit/process.js';
import { fakeServer } from './kit/server.js';
import { scratch } from './kit/temp.js';
import { until, within } from './kit/wait.js';

const ENTRY = join(import.meta.dir, '../../desktop/src/server/entry.ts');
const LOOPBACK = '127.0.0.1';
const READY_WAIT_MS = 60_000;
const POLL_MS = 100;
const STOP_WAIT_MS = 10_000;
const TEST_MS = 90_000;
const ANY_PORT = 0;
const CLEAN_EXIT = 0;

const place = scratch('stop');
afterAll(() => rmSync(place, { recursive: true, force: true }));

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const answers = async (url: string) => { try { return (await fetch(url)).ok; } catch { return false; } };

const holds = (check: () => boolean | Promise<boolean>, ms: number): Promise<boolean> => until(async () => ((await check()) ? true : undefined), ms, 'the state to hold', POLL_MS).catch(() => false);

function slowDocker(): { path: string; pidFile: string } {
  const pidFile = join(scratch('docker-pid'), 'docker.pid');
  const { path } = fakePrograms({ docker: `#!/bin/sh\necho $$ > "${pidFile}.part" && mv "${pidFile}.part" "${pidFile}"\nexec sleep 300\n` });
  return { path, pidFile };
}

function spawnServer(port: number) {
  const home = mkdtempSync(join(place, 'home-'));
  const files = join(home, '..', `files-${Date.now()}`);
  mkdirSync(files);
  const { path, pidFile } = slowDocker();
  const server = startProcess([process.execPath, ENTRY], {
    cwd: files, stdin: 'pipe', stdout: 'ignore', stderr: 'pipe',
    env: { ...process.env, PATH: path, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port), DUCKDOCK_WEB_DIST: files, DUCKDOCK_SERVER_FILES: files },
  });
  return { home, pidFile, server };
}

async function startedServer() {
  const { home, pidFile, server } = spawnServer(ANY_PORT);
  const ready = await holds(async () => {
    const port = listeningIn(home, server.pid);
    return port !== null && existsSync(pidFile) && (await answers(`http://${LOOPBACK}:${port}/healthz`));
  }, READY_WAIT_MS);
  if (!ready) throw new Error(`the server did not start: ${await new Response(server.stderr).text()}`);
  return { server, child: Number(readFileSync(pidFile, 'utf8').trim()) };
}

test.skipIf(process.platform === 'win32')('closing the server stdin stops the programs it started and exits cleanly', async () => {
  const { server, child } = await startedServer();
  expect(alive(child)).toBe(true);
  server.stdin.end();
  expect(await within(server.exited, STOP_WAIT_MS)).toBe(CLEAN_EXIT);
  expect(await holds(() => !alive(child), STOP_WAIT_MS)).toBe(true);
}, TEST_MS);

test.skipIf(process.platform === 'win32')('SIGTERM stops the programs the server started and exits cleanly', async () => {
  const { server, child } = await startedServer();
  expect(alive(child)).toBe(true);
  server.kill('SIGTERM');
  expect(await within(server.exited, STOP_WAIT_MS)).toBe(CLEAN_EXIT);
  expect(await holds(() => !alive(child), STOP_WAIT_MS)).toBe(true);
}, TEST_MS);

test.skipIf(process.platform === 'win32')('a program started while the server stops its programs is stopped too before the server exits', async () => {
  const pidFile = join(mkdtempSync(join(place, 'late-')), 'late.pid');
  const stopper = startProcess([process.execPath, join(import.meta.dir, 'kit', 'stopWithLateChild.ts'), pidFile], { stdout: 'ignore', stderr: 'pipe' });
  expect(await within(stopper.exited, STOP_WAIT_MS)).toBe(CLEAN_EXIT);
  const late = Number(readFileSync(pidFile, 'utf8').trim());
  expect(await holds(() => !alive(late), STOP_WAIT_MS)).toBe(true);
}, TEST_MS);

test.skipIf(process.platform === 'win32')('a server whose port is taken stops the programs it already started before it exits', async () => {
  const taker = fakeServer(() => new Response('taken'));
  try {
    const { pidFile, server } = spawnServer(taker.port);
    expect(await within(server.exited, READY_WAIT_MS)).toBe(PORT_TAKEN_EXIT);
    const started = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8').trim()) : null;
    expect(started === null || !alive(started)).toBe(true);
  } finally { taker.stop(); }
}, TEST_MS);
