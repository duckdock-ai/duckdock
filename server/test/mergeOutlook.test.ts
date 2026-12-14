import { expect, test } from 'bun:test';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mergeState } from '../src/platform/git.js';
import { git, repository } from './instance.js';

test('a change the worker left uncommitted is counted and said to be committed on apply', async () => {
  const repo = repository({ 'calc.js': 'export const add = (a, b) => a + b;\n' });
  const worktree = `${repo}-task`;
  try {
    git(repo, 'worktree', 'add', '-q', '-b', 'duckdock/t1', worktree);
    writeFileSync(join(worktree, 'calc.js'), 'export const add = (a, b) => a + b;\nexport const square = (x) => x * x;\n');
    const project = { id: 'p', repo_path: repo, base_branch: 'main' };
    const task = { id: 't1', title: 'Square', branch: 'duckdock/t1', worktree, delivered: '' };
    expect(await mergeState(project, task)).toMatchObject({ ahead: 0, files: 1, uncommitted: true });
    git(worktree, 'add', '-A');
    git(worktree, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Square');
    expect(await mergeState(project, task)).toMatchObject({ ahead: 1, files: 1, uncommitted: false });
  } finally {
    rmSync(worktree, { recursive: true, force: true });
    rmSync(repo, { recursive: true, force: true });
  }
});
