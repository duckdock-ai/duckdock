import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { scratch } from './kit/temp.js';
import { runProgram } from './kit/process.js';

const CLI = join(import.meta.dir, '..', '..', 'cli', 'bin', 'duckdock.mjs');

test('the command line starts and names its version', () => {
  const ran = runProgram([process.execPath, CLI, '--version'], { env: { ...process.env, DUCKDOCK_HOME: scratch('cli') } });
  expect(ran.stderr).toBe('');
  expect(ran.stdout).toMatch(/^DuckDock \d+\.\d+\.\d+/);
});
