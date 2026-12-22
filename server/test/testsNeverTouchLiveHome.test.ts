import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { scratch } from './kit/temp.js';
import { runProgram } from './kit/process.js';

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
  const done = runProgram([process.execPath, ...args], { cwd, env });
  return { code: done.status, output: `${done.stdout}${done.stderr}` };
};

test('a test file run from the repository root gets its own data folder and leaves the person\'s home alone', () => {
  const home = scratch('person');
  const run = ran(['test', './server/test/chatAttached.test.ts'], ROOT, withoutHome(home));
  expect(run.output).toMatch(/\b[1-9]\d* pass/);
  expect(run.code).toBe(0);
  expect(existsSync(join(home, LIVE_FOLDER))).toBe(false);
}, RUN_WITHIN_MS);

test('under a test run the default data folder is refused with a reason, before anything is written', () => {
  const home = scratch('person');
  const run = ran(['-e', `await import(${JSON.stringify(HOME_MODULE)})`], scratch('cwd'), { ...withoutHome(home), NODE_ENV: 'test' });
  expect(run.code).not.toBe(0);
  expect(run.output).toContain('DUCKDOCK_HOME');
  expect(existsSync(join(home, LIVE_FOLDER))).toBe(false);
}, RUN_WITHIN_MS);
