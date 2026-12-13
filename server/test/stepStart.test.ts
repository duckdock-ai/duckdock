import { afterAll, expect, test } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { forgetStepStart, markStepStart, stepRef } from '../src/platform/stepStart.js';
import { git, repository } from './instance.js';

const TASK = 'task-1';
const repo = repository({ 'README.md': 'start\n', 'kept.txt': 'kept\n' });
afterAll(() => rmSync(repo, { recursive: true, force: true }));

const changedSince = (ref: string) => {
  const tracked = git(repo, 'diff', '--name-only', ref).split('\n').filter(Boolean);
  const fresh = git(repo, 'ls-files', '--others', '--exclude-standard').split('\n').filter(Boolean);
  return [...tracked, ...fresh].sort();
};

test('the last step shows only what changed after the step started', async () => {
  writeFileSync(join(repo, 'README.md'), 'changed before the step\n');
  writeFileSync(join(repo, 'before.txt'), 'made before the step\n');
  await markStepStart(repo, TASK);
  writeFileSync(join(repo, 'kept.txt'), 'changed by the step\n');
  writeFileSync(join(repo, 'made.txt'), 'made by the step\n');
  expect(changedSince(stepRef(TASK))).toEqual(['kept.txt', 'made.txt']);
  expect(changedSince('HEAD')).toEqual(['README.md', 'before.txt', 'kept.txt', 'made.txt']);
});

test('a forgotten step start leaves no reference behind', async () => {
  await forgetStepStart(repo, TASK);
  expect(git(repo, 'for-each-ref', 'refs/duckdock')).toBe('');
});
