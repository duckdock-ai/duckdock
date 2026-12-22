import { spawnSync } from 'node:child_process';
import { endsWithServer } from './windowsJob.js';

const STEP_WITHIN_MS = 3_000;
const STOPPED_CLEANLY = 0;
const STOP_SIGNALS = ['SIGTERM', 'SIGINT'] as const;
const WINDOWS = process.platform === 'win32';
export const HELD_IN_OWN_GROUP = !WINDOWS;

interface Child {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  kill(signal: NodeJS.Signals): boolean;
  once(event: 'exit' | 'error', listener: () => void): unknown;
}

const held = new Map<Promise<void>, () => void>();
const lastSteps: (() => void)[] = [];
const firstSteps: (() => Promise<unknown> | void)[] = [];
let stopping: Promise<never> | null = null;
let endingChildren = false;

const running = (child: Child) => child.exitCode === null && child.signalCode === null;

export const treeKillCommand = (pid: number, system: NodeJS.Platform = process.platform): string[] | null => (system === 'win32' ? ['taskkill', '/T', '/F', '/PID', String(pid)] : null);

export function killTree(pid: number): boolean {
  const [file, ...args] = treeKillCommand(pid) ?? [];
  if (file) return spawnSync(file, args, { stdio: 'ignore', windowsHide: true }).status === 0;
  try { process.kill(-pid, 'SIGKILL'); return true; } catch { return false; }
}

export function killGroup(child: Child): void {
  if (!child.pid || !running(child)) return;
  if (!killTree(child.pid)) child.kill('SIGKILL');
}

export function holdChild(child: Child): void {
  if (!running(child)) return;
  endsWithServer(child.pid);
  const ended = new Promise<void>((resolve) => {
    child.once('exit', () => resolve());
    child.once('error', () => resolve());
  });
  const end = () => killGroup(child);
  held.set(ended, end);
  void ended.then(() => { held.delete(ended); });
  if (endingChildren) end();
}

export const whenServerStops = (step: () => Promise<unknown> | void): void => { firstSteps.push(step); };
export const lastWhenServerStops = (step: () => void): void => { lastSteps.push(step); };

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const within = (work: Promise<unknown>, ms: number) => new Promise<void>((resolve) => {
  const timer = setTimeout(resolve, ms);
  void work.finally(() => { clearTimeout(timer); resolve(); });
});

async function allEnded(): Promise<void> {
  while (held.size) await Promise.all(held.keys());
}

async function endChildren(): Promise<void> {
  endingChildren = true;
  for (const end of held.values()) end();
  await within(allEnded(), STEP_WITHIN_MS);
}

async function stopAll(exitCode: number): Promise<never> {
  await within(Promise.allSettled(firstSteps.map(async (step) => step())), STEP_WITHIN_MS);
  await endChildren();
  for (const step of lastSteps) {
    try { step(); } catch (e) { console.error('duckdock stop step failed:', said(e)); }
  }
  return process.exit(exitCode);
}

export const stopServer = (exitCode = STOPPED_CLEANLY): Promise<never> => (stopping ??= stopAll(exitCode));

export function stopOnSignals(): void {
  for (const signal of STOP_SIGNALS) process.on(signal, () => void stopServer());
}
