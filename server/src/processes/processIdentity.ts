import { execFileSync } from 'node:child_process';


const ASK_TIMEOUT_MS = 2000;
const GRACE_MS = 5000;

export function birthOf(pid: number): string | null {
  try { return execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: ASK_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; }
  catch { return null; }
}
export const isSame = (pid: number, birth: string): boolean => birthOf(pid) === birth;

function signal(pgid: number, name: NodeJS.Signals | 0): boolean {
  try { process.kill(-pgid, name); return true; } catch { return false; }
}
export const groupAlive = (pgid: number): boolean => signal(pgid, 0);

export function endGroup(pgid: number): boolean {
  if (!signal(pgid, 'SIGTERM')) return false;
  setTimeout(() => { signal(pgid, 'SIGKILL'); }, GRACE_MS).unref();
  return true;
}
