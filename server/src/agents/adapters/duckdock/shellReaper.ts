import { spawnSync } from 'node:child_process';
import type { Entry, SessionStore } from './sessionStore.js';

export const START_TOLERANCE_MS = 2000;

export interface ProcessLog { started(pid: number): void; ended(pid: number): void }
export interface ShellLog extends ProcessLog { bind(sessionId: string): void; endAll(): void }
export interface RecordedShell { pid: number; started: number }

export function liveShells(entries: Entry[]): RecordedShell[] {
  const live = new Map<number, RecordedShell>();
  for (const entry of entries) {
    if (entry.kind !== 'shell') continue;
    if (entry.live) live.set(entry.pid, { pid: entry.pid, started: entry.started });
    else live.delete(entry.pid);
  }
  return [...live.values()];
}

export function shellLog(store: SessionStore): ShellLog {
  let session: string | null = null;
  const live = new Map<number, number>();
  const write = (pid: number, started: number, running: boolean) => { if (session) store.append(session, { kind: 'shell', pid, started, live: running }); };
  const ended = (pid: number) => {
    const started = live.get(pid);
    if (started === undefined) return;
    live.delete(pid);
    write(pid, started, false);
  };
  return {
    bind: (sessionId) => {
      session = sessionId;
      for (const [pid, started] of live) write(pid, started, true);
    },
    started: (pid) => {
      const started = Date.now();
      live.set(pid, started);
      write(pid, started, true);
    },
    ended,
    endAll: () => { for (const pid of [...live.keys()]) ended(pid); },
  };
}

export function processStart(pid: number): number | null {
  const ran = spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } });
  if (ran.status !== 0) return null;
  const at = Date.parse(`${ran.stdout.trim()} UTC`);
  return Number.isNaN(at) ? null : at;
}

const sameProcess = (shell: RecordedShell, began: number | null): boolean => began !== null && Math.abs(began - shell.started) <= START_TOLERANCE_MS;

function killGroup(pid: number): void {
  try { process.kill(-pid, 'SIGKILL'); } catch (gone) { if (!(gone instanceof Error)) throw gone; }
}

export function reapShells(store: SessionStore, sessionId: string, startOf: (pid: number) => number | null = processStart): void {
  for (const shell of liveShells(store.read(sessionId) ?? [])) {
    if (sameProcess(shell, startOf(shell.pid))) killGroup(shell.pid);
    store.append(sessionId, { kind: 'shell', pid: shell.pid, started: shell.started, live: false });
  }
}
