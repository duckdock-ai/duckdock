import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CLI = join(import.meta.dir, '..', '..', 'cli', 'bin', 'duckdock.mjs');

test('the command line starts and names its version', () => {
  const ran = Bun.spawnSync(['bun', CLI, '--version'], { env: { ...process.env, DUCKDOCK_HOME: mkdtempSync(join(tmpdir(), 'duckdock-cli-')) }, stdout: 'pipe', stderr: 'pipe' });
  expect(ran.stderr.toString()).toBe('');
  expect(ran.stdout.toString()).toMatch(/^DuckDock \d+\.\d+\.\d+/);
});
