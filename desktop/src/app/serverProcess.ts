import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import type { ServerLaunch } from './config.js';
import { LOOPBACK } from './serverPort.js';

const READY_POLL_MS = 250;
const READY_WAIT_MS = 60_000;
export const STOP_GRACE_MS = 5_000;
export const KILL_WAIT_MS = 1_000;
const LOG_TAIL_LINES = 40;
const READY_PATH = '/readyz';
const WINDOWS = process.platform === 'win32';

export type ServerLog = (line: string) => void;
export interface RunningServer { url: string; stop: () => Promise<void>; logTail: () => string }
export interface ServerStart {
  launch: ServerLaunch;
  home: string;
  path: string | undefined;
  port: number;
  log: ServerLog;
  exited: (code: number | null, signal: NodeJS.Signals | null) => void;
}

function keepTail(child: ChildProcess) {
  const lines: string[] = [];
  const take = (chunk: Buffer) => {
    process.stdout.write(chunk);
    lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    lines.splice(0, Math.max(0, lines.length - LOG_TAIL_LINES));
  };
  child.stdout?.on('data', take);
  child.stderr?.on('data', take);
  return () => lines.join('\n');
}

async function answers(url: string): Promise<boolean> {
  try { return (await fetch(`${url}${READY_PATH}`)).ok; } catch { return false; }
}

function waitReady(child: ChildProcess, url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const exited = () => reject(new Error('exited'));
    child.once('exit', exited);
    const poll = async () => {
      if (await answers(url)) { child.off('exit', exited); resolve(); return; }
      if (child.exitCode !== null) return;
      if (Date.now() - started > READY_WAIT_MS) { child.off('exit', exited); reject(new Error('timeout')); return; }
      setTimeout(() => void poll(), READY_POLL_MS);
    };
    void poll();
  });
}

const ended = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;

function exitWithin(child: ChildProcess, ms: number): Promise<boolean> {
  return new Promise((resolve) => {
    if (ended(child)) { resolve(true); return; }
    const finish = (exited: boolean) => { clearTimeout(timer); child.off('exit', onExit); resolve(exited); };
    const onExit = () => finish(true);
    const timer = setTimeout(() => finish(false), ms);
    child.once('exit', onExit);
  });
}

const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

function signalTree(child: ChildProcess, signal: NodeJS.Signals, log: ServerLog) {
  const pid = child.pid;
  if (pid === undefined) { log(`server stop: the server has no process id; ${signal} not sent`); return; }
  if (WINDOWS) {
    try { execFileSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true }); log(`server stop: taskkill /T /F on the server's process tree ${pid}`); }
    catch (error) { log(`server stop: taskkill on ${pid} failed: ${reason(error)}`); }
    return;
  }
  try { process.kill(-pid, signal); log(`server stop: ${signal} to the server's process group ${pid}`); }
  catch (error) {
    log(`server stop: ${signal} to the process group ${pid} failed (${reason(error)}); sending it to the server alone`);
    child.kill(signal);
  }
}

function clearLeftovers(child: ChildProcess, log: ServerLog) {
  const pid = child.pid;
  if (WINDOWS || pid === undefined) return;
  try { process.kill(-pid, 'SIGTERM'); log(`server stop: the server had already ended; SIGTERM to what was left of its process group ${pid}`); }
  catch { log('server stop: the server had already ended and left no processes behind'); }
}

async function stopTree(child: ChildProcess, log: ServerLog) {
  if (ended(child)) { clearLeftovers(child, log); return; }
  signalTree(child, 'SIGTERM', log);
  if (await exitWithin(child, STOP_GRACE_MS)) { log('server stop: the server exited'); return; }
  log(`server stop: the server did not exit within ${STOP_GRACE_MS} ms of SIGTERM`);
  signalTree(child, 'SIGKILL', log);
  if (await exitWithin(child, KILL_WAIT_MS)) { log('server stop: the server exited after SIGKILL'); return; }
  log(`server stop: the server did not exit within ${KILL_WAIT_MS} ms of SIGKILL; DuckDock stops waiting for it`);
}

function stopper(child: ChildProcess, log: ServerLog) {
  let stopping: Promise<void> | null = null;
  return () => (stopping ??= stopTree(child, log));
}

export async function startServer({ launch, home, path, port, log, exited }: ServerStart): Promise<RunningServer> {
  mkdirSync(home, { recursive: true });
  const child = spawn(launch.command, launch.args, {
    cwd: launch.cwd,
    detached: !WINDOWS,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...launch.env, PATH: path, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port) },
  });
  child.once('exit', exited);
  const logTail = keepTail(child);
  const url = `http://${LOOPBACK}:${port}`;
  const stop = stopper(child, log);
  try { await waitReady(child, url); }
  catch (e) { await stop(); throw new ServerStartFailed(logTail(), e); }
  return { url, stop, logTail };
}

export class ServerStartFailed extends Error {
  constructor(readonly log: string, cause: unknown) { super('The DuckDock server did not start', { cause }); }
}
