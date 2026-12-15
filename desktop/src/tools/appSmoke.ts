import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DESKTOP_LOG, LOGS_FOLDER, QUIT_ARGUMENT, WINDOW_OPENED } from '../app/endings.js';
import { LISTENING_FILE, LOOPBACK, PORT_FILE } from '../app/serverPort.js';
import { installedForUser } from './steps.js';

const PRODUCT_EXECUTABLE = 'DuckDock.exe';
const SERVER_IMAGE = 'duckdock-server.exe';
const READY_WAIT_MS = 120_000;
const GONE_WAIT_MS = 20_000;
const POLL_MS = 500;
const READY_PATH = '/readyz';
const RESERVED_RANGE_SIZE = '1';
const REMOVE_TRIES = 20;
const REMOVE_PAUSE_MS = 250;

interface Scenario { name: string; keptPort: () => Promise<{ port: number; release: () => void }>; end: 'quit' | 'killed' }

function refuse(message: string, home?: string): never {
  if (home) console.error(readLog(home));
  console.error(`desktop app smoke: ${message}`);
  process.exit(1);
}

function readLog(home: string): string {
  const file = join(home, LOGS_FOLDER, DESKTOP_LOG);
  return existsSync(file) ? readFileSync(file, 'utf8') : '(no desktop.log)';
}

function installedApp(): string {
  const { programs, folders, found } = installedForUser(PRODUCT_EXECUTABLE);
  if (!found) refuse(`no installed ${PRODUCT_EXECUTABLE} under ${programs}: ${folders.join(', ')}`);
  return join(found, PRODUCT_EXECUTABLE);
}

async function output(command: string[]): Promise<string> {
  const child = Bun.spawn(command, { stdout: 'pipe', stderr: 'inherit' });
  const text = await new Response(child.stdout).text();
  const code = await child.exited;
  if (code !== 0) throw new Error(`${command.join(' ')} exited with ${code}`);
  return text;
}

async function serversRunning(): Promise<number[]> {
  const listed = await output(['tasklist', '/FI', `IMAGENAME eq ${SERVER_IMAGE}`, '/FO', 'CSV', '/NH']);
  return listed.split('\n').filter((line) => line.includes(SERVER_IMAGE)).map((line) => Number(line.split('","')[1]));
}

async function processNames(): Promise<Set<string>> {
  const listed = await output(['tasklist', '/FO', 'CSV', '/NH']);
  return new Set(listed.split('\n').map((line) => line.split('","')[0]?.replace(/^"/, '') ?? '').filter(Boolean));
}

async function waitFor<T>(read: () => Promise<T | undefined>, withinMs: number): Promise<T | undefined> {
  const deadline = Date.now() + withinMs;
  while (Date.now() < deadline) {
    const got = await read();
    if (got !== undefined) return got;
    await Bun.sleep(POLL_MS);
  }
  return undefined;
}

async function answers(port: number): Promise<boolean> {
  try { return (await fetch(`http://${LOOPBACK}:${port}${READY_PATH}`)).ok; } catch { return false; }
}

function listeningPort(home: string): number | undefined {
  try { return Number(JSON.parse(readFileSync(join(home, LISTENING_FILE), 'utf8')).port); } catch { return undefined; }
}

async function takenPort() {
  const taker = Bun.listen({ hostname: LOOPBACK, port: 0, socket: { data: () => undefined } });
  return { port: taker.port, release: () => taker.stop(true) };
}

async function reservedPort() {
  const probe = Bun.listen({ hostname: LOOPBACK, port: 0, socket: { data: () => undefined } });
  const port = probe.port;
  probe.stop(true);
  const range = ['excludedportrange', 'protocol=tcp', `startport=${port}`, `numberofports=${RESERVED_RANGE_SIZE}`];
  await output(['netsh', 'int', 'ipv4', 'add', ...range]);
  return { port, release: () => { Bun.spawnSync(['netsh', 'int', 'ipv4', 'delete', ...range]); } };
}

async function runScenario(app: string, scenario: Scenario) {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-app-smoke-'));
  const kept = await scenario.keptPort();
  writeFileSync(join(home, PORT_FILE), JSON.stringify({ port: kept.port }));
  const env = { ...process.env, DUCKDOCK_HOME: home };
  const shown = Bun.spawn([app], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  try {
    const opened = await waitFor(async () => (readLog(home).includes(WINDOW_OPENED) ? true : shown.exitCode === null ? undefined : false), READY_WAIT_MS);
    if (!opened) refuse(`${scenario.name}: the app opened no window (exit ${shown.exitCode})`, home);
    if (!readLog(home).includes(`port ${kept.port} is taken`)) refuse(`${scenario.name}: the app did not say port ${kept.port} is taken`, home);
    const port = listeningPort(home);
    if (port === undefined || port === kept.port || !(await answers(port))) refuse(`${scenario.name}: the server does not answer on a free port (${port})`, home);
    if (scenario.end === 'quit') await Bun.spawn([app, QUIT_ARGUMENT], { env, stdio: ['ignore', 'inherit', 'inherit'] }).exited;
    else await output(['taskkill', '/F', '/PID', String(shown.pid)]);
    const ended = await waitFor(async () => (shown.exitCode === null ? undefined : true), GONE_WAIT_MS);
    if (!ended) refuse(`${scenario.name}: the app did not end`, home);
    const left = await waitFor(async () => ((await serversRunning()).length === 0 ? true : undefined), GONE_WAIT_MS);
    if (!left) refuse(`${scenario.name}: ${SERVER_IMAGE} still runs after the app ended: ${(await serversRunning()).join(', ')}`, home);
    console.log(readLog(home));
  } finally {
    kept.release();
    if (shown.exitCode === null) shown.kill();
  }
  try { rmSync(home, { recursive: true, force: true, maxRetries: REMOVE_TRIES, retryDelay: REMOVE_PAUSE_MS }); }
  catch (error) {
    const added = [...(await processNames())].filter((name) => !startedWith.has(name));
    console.error(await output(['powershell', '-NoProfile', '-Command', `Get-CimInstance Win32_Process | Where-Object { @(${added.map((name) => `'${name}'`).join(',') || "''"}) -contains $_.Name } | Format-List ProcessId,ParentProcessId,Name,CommandLine`]));
    const held = existsSync(home) ? readdirSync(home, { recursive: true }).map(String) : [];
    refuse(`${scenario.name}: something the app started still holds its data folder after it ended (${String(error)}); left in it: ${held.join(', ') || 'nothing'}; programs running now that were not before: ${added.join(', ') || 'none'}`);
  }
  console.log(`desktop app smoke: ${scenario.name}: a free port was taken, the window opened, and nothing the app started is left after it ended`);
}

if (process.platform !== 'win32') refuse('the app smoke runs on Windows');
const app = installedApp();
const startedWith = await processNames();
const before = await serversRunning();
if (before.length) refuse(`${SERVER_IMAGE} already runs before the app smoke: ${before.join(', ')}`);
await runScenario(app, { name: 'kept port taken, then Quit', keptPort: takenPort, end: 'quit' });
await runScenario(app, { name: 'kept port reserved by Windows, then Quit', keptPort: reservedPort, end: 'quit' });
await runScenario(app, { name: 'kept port taken, then the app is killed', keptPort: takenPort, end: 'killed' });
