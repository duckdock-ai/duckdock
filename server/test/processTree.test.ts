import { expect, test } from 'bun:test';
import { spawn } from 'node:child_process';
import { startCommand, startedAt, startOutputAt } from '../src/platform/processStarted.js';
import { killTree, treeKillCommand } from '../src/platform/serverStop.js';
import { birthOf, endGroup, groupAlive } from '../src/processes/processIdentity.js';

const WINDOWS_PID = 4321;
const GONE_WITHIN_MS = 3_000;
const POLL_MS = 50;
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

async function goneWithin(pid: number, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) { if (!alive(pid)) return true; await Bun.sleep(POLL_MS); }
  return !alive(pid);
}

test('on Windows a process tree is ended with taskkill over the whole tree, elsewhere by its process group', () => {
  expect(treeKillCommand(WINDOWS_PID, 'win32')).toEqual(['taskkill', '/T', '/F', '/PID', String(WINDOWS_PID)]);
  expect(treeKillCommand(WINDOWS_PID, 'darwin')).toBeNull();
  expect(treeKillCommand(WINDOWS_PID, 'linux')).toBeNull();
});

test('on Windows the start time of a process is read from PowerShell, elsewhere from ps', () => {
  const windows = startCommand(WINDOWS_PID, 'win32');
  expect(windows[0]).toBe('powershell.exe');
  expect(windows.join(' ')).toContain(`Get-Process -Id ${WINDOWS_PID}`);
  expect(startCommand(WINDOWS_PID, 'linux')).toEqual(['ps', '-o', 'lstart=', '-p', String(WINDOWS_PID)]);
  expect(startOutputAt('2026-12-16T04:44:12.9180000Z\r\n', 'win32')).toBe(Date.parse('2026-12-16T04:44:12.918Z'));
  expect(startOutputAt('Wed Dec 16 04:44:12 2026\n', 'linux')).toBe(Date.parse('Wed Dec 16 04:44:12 2026 UTC'));
  expect(startOutputAt('', 'win32')).toBeNull();
});

test('killing a tree ends the child and what it started', async () => {
  const parent = spawn('sh', ['-c', 'sleep 30 & echo $!; wait'], { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const grandchild = Number(await new Promise<string>((resolve) => { parent.stdout.once('data', (chunk: Buffer) => resolve(chunk.toString().trim())); }));
  expect(alive(grandchild)).toBe(true);
  expect(killTree(parent.pid ?? 0)).toBe(true);
  expect(await goneWithin(grandchild, GONE_WITHIN_MS)).toBe(true);
});

test('a process started by DuckDock is known by its start time and ended with its group', async () => {
  const child = spawn('sh', ['-c', 'sleep 30 & wait'], { detached: true, stdio: 'ignore' });
  const pid = child.pid ?? 0;
  const birth = birthOf(pid);
  expect(birth).toBe(String(startedAt(pid)));
  expect(groupAlive(pid)).toBe(true);
  expect(endGroup(pid)).toBe(true);
  expect(await goneWithin(pid, GONE_WITHIN_MS)).toBe(true);
});
