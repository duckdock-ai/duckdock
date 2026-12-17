import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '..', '..');
const HOME_MODULE = resolve(import.meta.dir, '..', 'src', 'platform', 'home.ts');
const LIVE_FOLDER = '.duckdock';
const RUN_WITHIN_MS = 60_000;

const withoutHome = (home: string): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) if (value !== undefined && name !== 'DUCKDOCK_HOME') env[name] = value;
  return { ...env, HOME: home };
};

const ran = (args: string[], cwd: string, env: Record<string, string>) => {
  const done = Bun.spawnSync([process.execPath, ...args], { cwd, env, stdout: 'pipe', stderr: 'pipe' });
  return { code: done.exitCode, output: `${done.stdout.toString()}${done.stderr.toString()}` };
};

test('a test file run from the repository root gets its own data folder and leaves the person\'s home alone', () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-person-'));
  const run = ran(['test', './server/test/chatAttached.test.ts'], ROOT, withoutHome(home));
  expect(run.output).toMatch(/\b[1-9]\d* pass/);
  expect(run.code).toBe(0);
  expect(existsSync(join(home, LIVE_FOLDER))).toBe(false);
}, RUN_WITHIN_MS);

test('under a test run the default data folder is refused with a reason, before anything is written', () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-person-'));
  const run = ran(['-e', `await import(${JSON.stringify(HOME_MODULE)})`], tmpdir(), { ...withoutHome(home), NODE_ENV: 'test' });
  expect(run.code).not.toBe(0);
  expect(run.output).toContain('DUCKDOCK_HOME');
  expect(existsSync(join(home, LIVE_FOLDER))).toBe(false);
}, RUN_WITHIN_MS);
