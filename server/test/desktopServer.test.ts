import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOOPBACK, PORT_FILE } from '../../desktop/src/app/serverPort.js';
import { STOP_GRACE_MS, ServerStartFailed, startServer } from '../../desktop/src/app/serverProcess.js';
import { until } from './kit/wait.js';

const GONE_WITHIN_MS = 5_000;
const STUBBORN_TEST_MS = 20_000;
const HERMES_BUDGET_MS = 7_000;

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const admitted = async () => undefined;

async function treeServer(stubborn: boolean, home = mkdtempSync(join(tmpdir(), 'duckdock-desktop-server-')), admit: (url: string) => Promise<void> = admitted, fake: Record<string, string> = {}) {
  const helperFile = join(home, 'helper.pid');
  const lines: string[] = [];
  const env: Record<string, string> = { DUCKDOCK_FAKE_HELPER: helperFile, ...(stubborn ? { DUCKDOCK_FAKE_STUBBORN: '1' } : {}), ...fake };
  const running = await startServer({
    launch: { command: process.execPath, args: [join(import.meta.dir, 'kit', 'desktopTreeServer.ts')], cwd: import.meta.dir, env },
    home,
    path: process.env.PATH,
    log: (line) => lines.push(line),
    admit,
    exited: () => undefined,
  });
  return { running, lines, helper: Number(readFileSync(helperFile, 'utf8')) };
}

test('stopping the server stops the processes it started too', async () => {
  const { running, lines, helper } = await treeServer(false);
  expect(alive(helper)).toBe(true);
  await running.stop();
  await until(async () => (alive(helper) ? undefined : true), GONE_WITHIN_MS, 'the helper the server started to end');
  expect(lines.some((line) => line.startsWith('server stop: SIGTERM to the server\'s process group'))).toBe(true);
  expect(lines).toContain('server stop: the server exited');
});

test('a server that ignores SIGTERM gets SIGKILL after the grace time, within the quit budget, each step logged', async () => {
  const { running, lines } = await treeServer(true);
  const started = Date.now();
  await running.stop();
  const took = Date.now() - started;
  expect(took).toBeGreaterThanOrEqual(STOP_GRACE_MS);
  expect(took).toBeLessThan(HERMES_BUDGET_MS);
  expect(lines).toContain(`server stop: the server did not exit within ${STOP_GRACE_MS} ms of SIGTERM`);
  expect(lines.some((line) => line.startsWith('server stop: SIGKILL to the server\'s process group'))).toBe(true);
  expect(lines).toContain('server stop: the server exited after SIGKILL');
}, STUBBORN_TEST_MS);

test('the server gets the same port on every launch, and a new one is kept when that port is taken', async () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-desktop-port-'));
  const portOf = (url: string) => Number(new URL(url).port);
  const first = await treeServer(false, home);
  const port = portOf(first.running.url);
  await first.running.stop();
  expect(JSON.parse(readFileSync(join(home, PORT_FILE), 'utf8'))).toEqual({ port });
  const again = await treeServer(false, home);
  expect(portOf(again.running.url)).toBe(port);
  await again.running.stop();
  const taker = createServer().listen(port, LOOPBACK);
  await new Promise((resolve) => taker.once('listening', resolve));
  const moved = await treeServer(false, home);
  taker.close();
  const movedPort = portOf(moved.running.url);
  expect(movedPort).not.toBe(port);
  expect(moved.lines).toContain(`server start: port ${port} is taken; the server takes any free port`);
  expect(JSON.parse(readFileSync(join(home, PORT_FILE), 'utf8'))).toEqual({ port: movedPort });
  await moved.running.stop();
  writeFileSync(join(home, PORT_FILE), 'not json');
  const fresh = await treeServer(false, home);
  expect(portOf(fresh.running.url)).toBeGreaterThan(0);
  await fresh.running.stop();
}, STUBBORN_TEST_MS);

test('a server that answers but cannot sign the window in is a failed start with its reason and its output, and it is stopped', async () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-desktop-admit-'));
  const signInFailed = new TypeError('fetch failed', { cause: new Error('read ECONNRESET') });
  const failed = await treeServer(false, home, async () => { throw signInFailed; }).catch((error: unknown) => error);
  if (!(failed instanceof ServerStartFailed)) throw new Error(`expected a failed start, got ${String(failed)}`);
  expect(failed.log).toContain('fetch failed: read ECONNRESET');
  expect(failed.log).toContain('tree server listening on');
  const helper = Number(readFileSync(join(home, 'helper.pid'), 'utf8'));
  await until(async () => (alive(helper) ? undefined : true), GONE_WITHIN_MS, 'the helper of the failed server to end');
});

test('what the server writes to its error output goes to the desktop log, so a crash says why', async () => {
  const { running, lines } = await treeServer(false);
  await until(async () => (lines.includes('server error output: tree server error line') ? true : undefined), GONE_WITHIN_MS, 'the error line in the log');
  await running.stop();
});

test('a server whose data is newer than it is a failed start that says so', async () => {
  const failed = await treeServer(false, undefined, admitted, { DUCKDOCK_FAKE_NEWER: '1' }).catch((error: unknown) => error);
  if (!(failed instanceof ServerStartFailed)) throw new Error(`expected a failed start, got ${String(failed)}`);
  expect(failed.newerData).toBe(true);
  expect(failed.log).toContain('this database was written by a newer DuckDock');
});

test('a server that fails for another reason is not taken for newer data', async () => {
  const failed = await treeServer(false, undefined, async () => { throw new Error('sign-in failed'); }).catch((error: unknown) => error);
  if (!(failed instanceof ServerStartFailed)) throw new Error(`expected a failed start, got ${String(failed)}`);
  expect(failed.newerData).toBe(false);
});
