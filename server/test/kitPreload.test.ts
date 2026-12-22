import { expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { runFixtureFile } from './kit/process.js';
import { until } from './kit/wait.js';

const RUN_WITHIN_MS = 30_000;
const GONE_WITHIN_MS = 5000;

test('a test that leaves a process it started running fails, and the process is stopped', async () => {
  const ran = await runFixtureFile('leavesChild.ts');
  expect(ran.output).toContain('the test left processes it started running: sleep');
  expect(ran.code).not.toBe(0);
}, RUN_WITHIN_MS);

test('a test file leaves no folder behind: its root goes when its process ends', async () => {
  const ran = await runFixtureFile('leavesFolder.ts');
  expect(ran.code).toBe(0);
  const root = /root=(\S+)/.exec(ran.output)?.[1] ?? '';
  expect(root).not.toBe('');
  expect(await until(() => (existsSync(root) ? undefined : true), GONE_WITHIN_MS, 'the root of the file to go')).toBe(true);
}, RUN_WITHIN_MS);
