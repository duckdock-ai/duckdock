import { afterAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { PORT_TAKEN_EXIT, listeningIn } from '../src/platform/listening.js';

const ENTRY = join(import.meta.dir, '../../desktop/src/server/entry.ts');
const LOOPBACK = '127.0.0.1';
const READY_WAIT_MS = 60_000;
const POLL_MS = 100;
const STOP_WAIT_MS = 10_000;
const TEST_MS = 90_000;
const ANY_PORT = 0;
const CLEAN_EXIT = 0;
const EXECUTABLE = 0o755;

const place = mkdtempSync(join(tmpdir(), 'duckdock-stop-'));
afterAll(() => rmSync(place, { recursive: true, force: true }));

const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
const answers = async (url: string) => { try { return (await fetch(url)).ok; } catch { return false; } };

async function until(check: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await check()) return true;
    await Bun.sleep(POLL_MS);
  }
  return check();
}

function slowDocker(): { bin: string; pidFile: string } {
  const bin = mkdtempSync(join(place, 'bin-'));
  const pidFile = join(bin, 'docker.pid');
  const docker = join(bin, 'docker');
  writeFileSync(docker, `#!/bin/sh\necho $$ > "${pidFile}.part" && mv "${pidFile}.part" "${pidFile}"\nexec sleep 300\n`);
  chmodSync(docker, EXECUTABLE);
  return { bin, pidFile };
}

function spawnServer(port: number) {
  const home = mkdtempSync(join(place, 'home-'));
  const files = join(home, '..', `files-${Date.now()}`);
  mkdirSync(files);
  const { bin, pidFile } = slowDocker();
  const server = Bun.spawn([process.execPath, ENTRY], {
    cwd: files, stdin: 'pipe', stdout: 'ignore', stderr: 'pipe',
    env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port), DUCKDOCK_WEB_DIST: files, DUCKDOCK_SERVER_FILES: files },
  });
  return { home, pidFile, server };
}

async function startedServer() {
  const { home, pidFile, server } = spawnServer(ANY_PORT);
  const ready = await until(async () => {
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
  expect(await Promise.race([server.exited, Bun.sleep(STOP_WAIT_MS).then(() => 'still running')])).toBe(CLEAN_EXIT);
  expect(await until(() => !alive(child), STOP_WAIT_MS)).toBe(true);
}, TEST_MS);

test.skipIf(process.platform === 'win32')('SIGTERM stops the programs the server started and exits cleanly', async () => {
  const { server, child } = await startedServer();
  expect(alive(child)).toBe(true);
  server.kill('SIGTERM');
  expect(await Promise.race([server.exited, Bun.sleep(STOP_WAIT_MS).then(() => 'still running')])).toBe(CLEAN_EXIT);
  expect(await until(() => !alive(child), STOP_WAIT_MS)).toBe(true);
}, TEST_MS);

test.skipIf(process.platform === 'win32')('a program started while the server stops its programs is stopped too before the server exits', async () => {
  const pidFile = join(mkdtempSync(join(place, 'late-')), 'late.pid');
  const script = join(place, `late-${Date.now()}.ts`);
  writeFileSync(script, [
    `import { spawn } from 'node:child_process';`,
    `import { writeFileSync } from 'node:fs';`,
    `const [, , stopModule, pidPath] = process.argv;`,
    `const { holdChild, stopServer } = await import(stopModule);`,
    `const start = () => { const child = spawn('sleep', ['300'], { detached: true, stdio: 'ignore' }); holdChild(child); return child; };`,
    `start().once('exit', () => { writeFileSync(pidPath, String(start().pid)); });`,
    `await stopServer();`,
  ].join('\n'));
  const stopper = Bun.spawn([process.execPath, script, join(import.meta.dir, '../src/platform/serverStop.js'), pidFile], { stdout: 'ignore', stderr: 'pipe' });
  expect(await Promise.race([stopper.exited, Bun.sleep(STOP_WAIT_MS).then(() => 'still running')])).toBe(CLEAN_EXIT);
  const late = Number(readFileSync(pidFile, 'utf8').trim());
  expect(await until(() => !alive(late), STOP_WAIT_MS)).toBe(true);
}, TEST_MS);

test.skipIf(process.platform === 'win32')('a server whose port is taken stops the programs it already started before it exits', async () => {
  const taker = Bun.serve({ hostname: LOOPBACK, port: ANY_PORT, fetch: () => new Response('taken') });
  try {
    const { pidFile, server } = spawnServer(taker.port ?? ANY_PORT);
    expect(await Promise.race([server.exited, Bun.sleep(READY_WAIT_MS).then(() => 'still running')])).toBe(PORT_TAKEN_EXIT);
    const started = existsSync(pidFile) ? Number(readFileSync(pidFile, 'utf8').trim()) : null;
    expect(started === null || !alive(started)).toBe(true);
  } finally { void taker.stop(true); }
}, TEST_MS);
