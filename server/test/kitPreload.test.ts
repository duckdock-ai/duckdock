import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startProcess } from './kit/process.js';
import { until } from './kit/wait.js';

const SERVER = join(import.meta.dir, '..');
const FILES = join('test', 'kit', 'fixtures', 'files');
const RUN_WITHIN_MS = 30_000;
const GONE_WITHIN_MS = 5000;

async function testFile(name: string): Promise<{ code: number; output: string }> {
  const child = startProcess([process.execPath, 'test', `./${join(FILES, name)}`], { cwd: SERVER, stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  return { code, output: `${out}${err}` };
}

test('a test that leaves a process it started running fails, and the process is stopped', async () => {
  const ran = await testFile('leavesChild.ts');
  expect(ran.output).toContain('the test left processes it started running: sleep');
  expect(ran.code).not.toBe(0);
}, RUN_WITHIN_MS);

test('a test file leaves no folder behind: its root goes when its process ends', async () => {
  const ran = await testFile('leavesFolder.ts');
  expect(ran.code).toBe(0);
  const root = /root=(\S+)/.exec(ran.output)?.[1] ?? '';
  expect(root).not.toBe('');
  expect(await until(() => (existsSync(root) ? undefined : true), GONE_WITHIN_MS, 'the root of the file to go')).toBe(true);
}, RUN_WITHIN_MS);
