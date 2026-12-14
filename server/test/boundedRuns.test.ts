import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitWith } from '../src/platform/gitRun.js';
import { m } from '../src/platform/i18n.js';
import { ENDED, runBounded } from '../src/platform/shell.js';
import { withStop } from '../src/platform/stopSignal.js';

const SHORT_MS = 300;
const WAIT_MS = 5000;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function gone(pid: number) {
  const until = Date.now() + WAIT_MS;
  while (alive(pid) && Date.now() < until) await Bun.sleep(50);
  return !alive(pid);
}

test('a command past its time is ended with everything it started, and the run says it timed out', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'duckdock-bounded-'));
  const pidFile = join(dir, 'child.pid');
  const began = Date.now();
  const ran = await runBounded('sh', ['-c', `sleep 60 & echo $! > ${pidFile}; wait`], { cwd: dir, env: process.env, timeoutMs: SHORT_MS });
  expect(ran.ended).toBe(ENDED.timedOut);
  expect(Date.now() - began).toBeLessThan(WAIT_MS);
  expect(await gone(Number(readFileSync(pidFile, 'utf8').trim()))).toBe(true);
  rmSync(dir, { recursive: true, force: true });
});

test('a stop of the step ends the commands it runs, and git called inside a stopped step fails with the reason', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'duckdock-bounded-'));
  const stop = new AbortController();
  const running = withStop(stop.signal, () => runBounded('sh', ['-c', 'sleep 60'], { cwd: dir, env: process.env, timeoutMs: 0 }));
  stop.abort();
  expect((await running).ended).toBe(ENDED.stopped);
  await expect(withStop(stop.signal, () => gitWith(dir, {}, ['init']))).rejects.toThrow(m().gitStopped('init'));
  rmSync(dir, { recursive: true, force: true });
});

test('git never waits for a person to type a password', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'duckdock-bounded-'));
  expect(await gitWith(dir, {}, ['-c', 'alias.env=!env', 'env'])).toContain('GIT_TERMINAL_PROMPT=0');
  rmSync(dir, { recursive: true, force: true });
});
