import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { LOOPBACK, type ServerLaunch } from './config.js';

const READY_POLL_MS = 250;
const READY_WAIT_MS = 60_000;
const STOP_GRACE_MS = 5_000;
const LOG_TAIL_LINES = 40;
const READY_PATH = '/readyz';

export interface RunningServer { url: string; stop: () => Promise<void>; logTail: () => string }
export interface ServerStart { launch: ServerLaunch; home: string; path: string | undefined }

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, LOOPBACK);
  await once(probe, 'listening');
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === 'string') throw new Error('The system gave no loopback port.');
  return address.port;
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

function stopper(child: ChildProcess) {
  return () => new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) { resolve(); return; }
    const force = setTimeout(() => child.kill('SIGKILL'), STOP_GRACE_MS);
    child.once('exit', () => { clearTimeout(force); resolve(); });
    child.kill('SIGTERM');
  });
}

export async function startServer({ launch, home, path }: ServerStart): Promise<RunningServer> {
  mkdirSync(home, { recursive: true });
  const port = await freePort();
  const child = spawn(launch.command, launch.args, {
    cwd: launch.cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, ...launch.env, PATH: path, DUCKDOCK_HOME: home, DUCKDOCK_PORT: String(port) },
  });
  const logTail = keepTail(child);
  const url = `http://${LOOPBACK}:${port}`;
  const stop = stopper(child);
  try { await waitReady(child, url); }
  catch (e) { await stop(); throw new ServerStartFailed(logTail(), e); }
  return { url, stop, logTail };
}

export class ServerStartFailed extends Error {
  constructor(readonly log: string, cause: unknown) { super('The DuckDock server did not start', { cause }); }
}
