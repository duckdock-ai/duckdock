import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { fitMessage, stepCommitWriter } from '../src/flows/commitMessage.js';
import { commitWork, git } from '../src/platform/git.js';
import { run } from '../src/platform/command.js';
import { configSet, serviceRun } from '../src/settings/config.js';

const repo = mkdtempSync(join(tmpdir(), 'duckdock-commit-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));

test('a written commit message is kept only when it passes the commit message check', () => {
  expect(fitMessage('feat(board): keep the filter when a task moves')).toBe('feat(board): keep the filter when a task moves');
  expect(fitMessage('```\nfix(flows): stop a step twice\n\nThe second stop did nothing.\n```')).toBe('fix(flows): stop a step twice\n\nThe second stop did nothing.');
  expect(fitMessage('Keep the filter when a task moves.')).toBeNull();
  expect(fitMessage(`feat(board): ${'a'.repeat(80)}`)).toBeNull();
  expect(fitMessage('feat(board): keep the filter\n\nCo-Authored-By: Claude <noreply@anthropic.com>')).toBeNull();
});

test('the commit messages role runs on the knowledge terms model, and without a model a commit takes the task title', async () => {
  await git(repo, 'init', '--quiet', '-b', 'main');
  writeFileSync(join(repo, 'a.txt'), 'one');
  await run(configSet, { key: 'knowledge_terms_model', value: '' }, { kind: 'operator' });
  expect(serviceRun('commits').model).toBe('');
  let seen = '';
  const writer = stepCommitWriter({ projectId: 'p', taskId: 't', title: 'Make the board faster', step: 'Coder', summary: 'Cached the lanes.' });
  expect(await commitWork(repo, async (staged) => { seen = staged; return writer(staged); })).toBe(true);
  expect(seen).toContain('a.txt');
  expect((await git(repo, 'log', '-1', '--format=%B')).trim()).toBe('Make the board faster');
});
