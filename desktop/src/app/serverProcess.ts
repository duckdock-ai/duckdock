import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import type { ServerLaunch } from './config.js';
import { ANY_PORT, LOOPBACK, NEWER_DATA_EXIT, PORT_TAKEN_EXIT, keepPort, keptPort, listeningOn, makeDataFolder } from './serverPort.js';

const READY_POLL_MS = 250;
const READY_WAIT_MS = 60_000;
export const STOP_GRACE_MS = 5_000;
export const KILL_WAIT_MS = 1_000;
const LOG_TAIL_LINES = 40;
const READY_PATH = '/readyz';
const WINDOWS = process.platform === 'win32';
const ASKED = WINDOWS ? 'its input closing' : 'SIGTERM';
const FORCED = WINDOWS ? 'taskkill' : 'SIGKILL';

export type ServerLog = (line: string) => void;
export interface RunningServer { url: string; stop: () => Promise<void>; logTail: () => string }
export interface ServerStart {
  launch: ServerLaunch;
  home: string;
  path: string | undefined;
  log: ServerLog;
  admit: (url: string) => Promise<void>;
  exited: (code: number | null, signal: NodeJS.Signals | null) => void;
}

function keepTail(child: ChildProcess, log: ServerLog) {
  const lines: string[] = [];
  const take = (chunk: Buffer) => {
    process.stdout.write(chunk);
    const said = chunk.toString('utf8').split('\n').filter(Boolean);
    lines.push(...said);
    lines.splice(0, Math.max(0, lines.length - LOG_TAIL_LINES));
    return said;
  };
  child.stdout?.on('data', take);
  child.stderr?.on('data', (chunk: Buffer) => { for (const line of take(chunk)) log(`server error output: ${line}`); });
  return () => lines.join('\n');
}

async function answers(url: string): Promise<boolean> {
  try { return (await fetch(`${url}${READY_PATH}`)).ok; } catch { return false; }
}

class PortTaken extends Error {}
class NewerData extends Error {}

function exitError(code: number | null, signal: NodeJS.Signals | null): Error {
  if (code === PORT_TAKEN_EXIT) return new PortTaken();
  if (code === NEWER_DATA_EXIT) return new NewerData('the data folder was written by a newer DuckDock');
  return new Error(`the server exited before it answered: code ${code}, signal ${signal}`);
}

function waitReady(child: ChildProcess, home: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const exited = (code: number | null, signal: NodeJS.Signals | null) => reject(exitError(code, signal));
    child.once('exit', exited);
    const poll = async () => {
      const port = child.pid === undefined ? null : listeningOn(home, child.pid);
      const url = `http://${LOOPBACK}:${port}`;
      if (port !== null && (await answers(url))) { child.off('exit', exited); resolve(url); return; }
      if (child.exitCode !== null) return;
      if (Date.now() - started > READY_WAIT_MS) { child.off('exit', exited); reject(new Error(`the server did not answer within ${READY_WAIT_MS} ms`)); return; }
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

const reason = (error: unknown): string => {
  if (!(error instanceof Error)) return String(error);
  return error.cause === undefined ? error.message : `${error.message}: ${reason(error.cause)}`;
};

function signalTree(child: ChildProcess, signal: NodeJS.Signals, log: ServerLog) {
  const pid = child.pid;
  if (pid === undefined) { log(`server stop: the server has no process id; ${signal} not sent`); return; }
  try { process.kill(-pid, signal); log(`server stop: ${signal} to the server's process group ${pid}`); }
  catch (error) {
    log(`server stop: ${signal} to the process group ${pid} failed (${reason(error)}); sending it to the server alone`);
    child.kill(signal);
  }
}

function askToStop(child: ChildProcess, log: ServerLog) {
  if (!WINDOWS) { signalTree(child, 'SIGTERM', log); return; }
  child.stdin?.end();
  log('server stop: closed the server\'s input, which runs its own stop');
}

function forceStop(child: ChildProcess, log: ServerLog) {
  const pid = child.pid;
  if (!WINDOWS || pid === undefined) { signalTree(child, 'SIGKILL', log); return; }
  try { execFileSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore', windowsHide: true }); log(`server stop: taskkill /T /F on the server's process tree ${pid}`); }
  catch (error) { log(`server stop: taskkill on ${pid} failed: ${reason(error)}`); }
}

function clearLeftovers(child: ChildProcess, log: ServerLog) {
  const pid = child.pid;
  if (WINDOWS || pid === undefined) return;
  try { process.kill(-pid, 'SIGTERM'); log(`server stop: the server had already ended; SIGTERM to what was left of its process group ${pid}`); }
  catch { log('server stop: the server had already ended and left no processes behind'); }
}

async function stopTree(child: ChildProcess, log: ServerLog) {
  if (ended(child)) { clearLeftovers(child, log); return; }
  askToStop(child, log);
  if (await exitWithin(child, STOP_GRACE_MS)) { log('server stop: the server exited'); return; }
  log(`server stop: the server did not exit within ${STOP_GRACE_MS} ms of ${ASKED}`);
  forceStop(child, log);
  if (await exitWithin(child, KILL_WAIT_MS)) { log(`server stop: the server exited after ${FORCED}`); return; }
  log(`server stop: the server did not exit within ${KILL_WAIT_MS} ms of ${FORCED}; DuckDock stops waiting for it`);
}

function stopper(child: ChildProcess, log: ServerLog) {
  let stopping: Promise<void> | null = null;
  return () => (stopping ??= stopTree(child, log));
}

async function startOn({ launch, home, path, log, admit, exited }: ServerStart, port: number): Promise<RunningServer> {
  const child = spawn(launch.command, launch.args, {
    cwd: launch.cwd,
    detached: !WINDOWS,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...launch.env, PATH: path, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port) },
  });
  child.once('exit', exited);
  const logTail = keepTail(child, log);
  const stop = stopper(child, log);
  try {
    const url = await waitReady(child, home);
    await admit(url);
    return { url, stop, logTail };
  } catch (e) {
    await stop();
    if (e instanceof PortTaken && port !== ANY_PORT) throw e;
    throw new ServerStartFailed(logTail(), e);
  }
}

export async function startServer(start: ServerStart): Promise<RunningServer> {
  makeDataFolder(start.home);
  const kept = keptPort(start.home);
  const running = await startOn(start, kept).catch((e: unknown) => {
    if (!(e instanceof PortTaken)) throw e;
    start.log(`server start: port ${kept} is taken; the server takes any free port`);
    return startOn(start, ANY_PORT);
  });
  keepPort(start.home, Number(new URL(running.url).port));
  return running;
}

export class ServerStartFailed extends Error {
  readonly log: string;
  readonly newerData: boolean;
  constructor(tail: string, cause: unknown) {
    super('The DuckDock server did not start', { cause });
    this.newerData = cause instanceof NewerData;
    this.log = [reason(cause), tail].filter(Boolean).join('\n');
  }
}
