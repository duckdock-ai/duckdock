import { startedAt } from '../platform/processStarted.js';
import { killTree } from '../platform/serverStop.js';

const GRACE_MS = 5000;
const WINDOWS = process.platform === 'win32';

export function birthOf(pid: number): string | null {
  const at = startedAt(pid);
  return at === null ? null : String(at);
}
export const isSame = (pid: number, birth: string): boolean => birthOf(pid) === birth;

function signal(pgid: number, name: NodeJS.Signals | 0): boolean {
  try { process.kill(WINDOWS ? pgid : -pgid, name); return true; } catch { return false; }
}
export const groupAlive = (pgid: number): boolean => signal(pgid, 0);

export function endGroup(pgid: number): boolean {
  if (WINDOWS) return groupAlive(pgid) && killTree(pgid);
  if (!signal(pgid, 'SIGTERM')) return false;
  setTimeout(() => { signal(pgid, 'SIGKILL'); }, GRACE_MS).unref();
  return true;
}

export const forceEndGroup = (pgid: number): boolean => (WINDOWS ? killTree(pgid) : signal(pgid, 'SIGKILL'));
