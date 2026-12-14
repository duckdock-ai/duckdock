import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOOPBACK, PORT_FILE, serverPort } from '../../desktop/src/app/serverPort.js';
import { STOP_GRACE_MS, startServer } from '../../desktop/src/app/serverProcess.js';
import { until } from './instance.js';

const GONE_WITHIN_MS = 5_000;
const STUBBORN_TEST_MS = 20_000;
const HERMES_BUDGET_MS = 7_000;

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function treeServer(stubborn: boolean) {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-desktop-server-'));
  const helperFile = join(home, 'helper.pid');
  const lines: string[] = [];
  const env: Record<string, string> = { DUCKDOCK_FAKE_HELPER: helperFile, ...(stubborn ? { DUCKDOCK_FAKE_STUBBORN: '1' } : {}) };
  const running = await startServer({
    launch: { command: process.execPath, args: [join(import.meta.dir, 'desktopTreeServer.ts')], cwd: import.meta.dir, env },
    home,
    path: process.env.PATH,
    port: await serverPort(home),
    log: (line) => lines.push(line),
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
  const first = await serverPort(home);
  expect(await serverPort(home)).toBe(first);
  const taker = createServer().listen(first, LOOPBACK);
  await new Promise((resolve) => taker.once('listening', resolve));
  const moved = await serverPort(home);
  taker.close();
  expect(moved).not.toBe(first);
  expect(JSON.parse(readFileSync(join(home, PORT_FILE), 'utf8'))).toEqual({ port: moved });
  expect(await serverPort(home)).toBe(moved);
  writeFileSync(join(home, PORT_FILE), 'not json');
  expect(await serverPort(home)).toBeGreaterThan(0);
});
