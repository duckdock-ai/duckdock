import { afterAll, expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LISTENING_FILE, PORT_TAKEN_EXIT, listeningIn } from '../src/platform/listening.js';
import { LISTENING_FILE as DESKTOP_LISTENING_FILE, PORT_TAKEN_EXIT as DESKTOP_PORT_TAKEN_EXIT } from '../../desktop/src/app/serverPort.js';
import { LOOPBACK, startInstance, until } from './instance.js';

const ENTRY = join(import.meta.dir, '..', 'src', 'index.ts');
const READY_WITHIN_MS = 20_000;
const homes: string[] = [];
afterAll(() => { for (const home of homes) rmSync(home, { recursive: true, force: true }); });

function server(port: number) {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-port-'));
  homes.push(home);
  const child = spawn(process.execPath, [ENTRY], { env: { ...process.env, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port), LANG: 'en_US.UTF-8' }, stdio: ['ignore', 'ignore', 'ignore'] });
  const exit = new Promise<number | null>((resolve) => { child.once('exit', resolve); });
  return { home, child, exit };
}

test('a server asked for port 0 listens on the port the system gives it and writes that port for its caller', async () => {
  const { home, child } = server(0);
  try {
    const port = await until(async () => listeningIn(home, child.pid ?? 0) ?? undefined, READY_WITHIN_MS, 'the server to say its port');
    expect(port).toBeGreaterThan(0);
    expect((await fetch(`http://${LOOPBACK}:${port}/healthz`)).ok).toBe(true);
  } finally { child.kill('SIGTERM'); }
}, READY_WITHIN_MS);

test('a server whose asked port is taken ends with its own exit code and says no port', async () => {
  const taker = Bun.serve({ hostname: LOOPBACK, port: 0, fetch: () => new Response('taken') });
  try {
    const { home, exit } = server(taker.port ?? 0);
    expect(await exit).toBe(PORT_TAKEN_EXIT);
    expect(existsSync(join(home, LISTENING_FILE))).toBe(false);
  } finally { void taker.stop(true); }
}, READY_WITHIN_MS);

test('a test instance reaches the server at the port the server got, after a restart too', async () => {
  const dock = await startInstance();
  try {
    const first = JSON.parse(readFileSync(join(dock.home, LISTENING_FILE), 'utf8'));
    expect(dock.url).toBe(`http://${LOOPBACK}:${first.port}`);
    await dock.restart();
    expect((await dock.raw('/healthz')).ok).toBe(true);
  } finally { await dock.stop(); }
}, READY_WITHIN_MS * 2);

test('the desktop app and the server read the same file and the same exit code', () => {
  expect(DESKTOP_LISTENING_FILE).toBe(LISTENING_FILE);
  expect(DESKTOP_PORT_TAKEN_EXIT).toBe(PORT_TAKEN_EXIT);
});
