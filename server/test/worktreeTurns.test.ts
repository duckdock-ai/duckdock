import { afterAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { dropWorktree, ensureWorktree, removeWorktree, throwawayCopy } from '../src/platform/git.js';

const TASKS_AT_ONCE = 2;
const HELD_SECONDS = 0.03;
const root = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-turns-')));
const repo = join(root, 'repo');
const shims = join(root, 'bin');
const log = join(root, 'git.log');
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
const path = process.env.PATH;
afterAll(() => { process.env.PATH = path; rmSync(root, { recursive: true, force: true }); });

mkdirSync(repo, { recursive: true });
mkdirSync(shims, { recursive: true });
execFileSync(realGit, ['init', '-q', '-b', 'main'], { cwd: repo });
execFileSync(realGit, ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'base'], { cwd: repo });
writeFileSync(log, '');
writeFileSync(join(shims, 'git'), [
  '#!/bin/sh',
  'for arg in "$@"; do',
  '  if [ "$arg" = worktree ]; then',
  `    echo "start $*" >> '${log}'`,
  `    sleep ${HELD_SECONDS}`,
  `    '${realGit}' "$@"; code=$?`,
  `    echo "end $*" >> '${log}'`,
  '    exit $code',
  '  fi',
  'done',
  `exec '${realGit}' "$@"`,
  '',
].join('\n'));
chmodSync(join(shims, 'git'), 0o755);

const project = { id: 'turns', repo_path: repo, base_branch: 'main' };
const task = (at: number) => ({ id: `task-${at}`, title: `Task ${at}`, worktree: null, branch: null, delivered: '' });
const overlaps = (): string[] => {
  const lines = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  return lines.filter((line, at) => line.startsWith('start') && lines[at + 1]?.startsWith('start'));
};

test('tasks that make and drop their working copies at once in one repository take turns at git worktree', async () => {
  process.env.PATH = [shims, path].join(delimiter);
  const made = await Promise.all(Array.from({ length: TASKS_AT_ONCE }, (_, at) => ensureWorktree(project, task(at))));
  const trial = await throwawayCopy(project, null, 'trial');
  await Promise.all([...made.map((one, at) => removeWorktree(project, { ...task(at), ...one })), dropWorktree(project, trial)]);
  process.env.PATH = path;
  expect(readFileSync(log, 'utf8')).toContain('worktree add');
  expect(overlaps()).toEqual([]);
  expect(execFileSync(realGit, ['worktree', 'list', '--porcelain'], { cwd: repo, encoding: 'utf8' }).match(/^worktree /gm)).toHaveLength(1);
});
