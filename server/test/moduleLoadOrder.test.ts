import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { scratch } from './kit/temp.js';
import { runProgram } from './kit/process.js';

const SERVER = join(import.meta.dir, '..');

test('the model answers module loads first without touching a runtime name before it exists', () => {
  const home = scratch('load');
  const ran = runProgram([process.execPath, '-e', "await import('./src/agents/directApi.ts')"], { cwd: SERVER, env: { ...process.env, DUCKDOCK_HOME: home } });
  expect(ran.stderr).not.toContain('before initialization');
  expect(ran.status).toBe(0);
});
