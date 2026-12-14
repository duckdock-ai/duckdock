import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SERVER = join(import.meta.dir, '..');

test('the model answers module loads first without touching a runtime name before it exists', () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-load-'));
  const ran = Bun.spawnSync(['bun', '-e', "await import('./src/agents/directApi.ts')"], { cwd: SERVER, env: { ...process.env, DUCKDOCK_HOME: home }, stderr: 'pipe' });
  expect(ran.stderr.toString()).not.toContain('before initialization');
  expect(ran.exitCode).toBe(0);
});
