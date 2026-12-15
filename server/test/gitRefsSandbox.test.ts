import { afterAll, describe, expect, test } from 'bun:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { bwrapArgs } from '../src/agents/adapters/duckdock/linuxSandbox.js';
import { confined, sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { isolationOf } from '../src/flows/policy.js';
import { gitPlacesOf } from '../src/flows/gitPlaces.js';
import { commitWork, ensureWorktree } from '../src/platform/git.js';

const SANDBOX_TEST_MS = 60_000;
const root = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-refs-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const repo = join(root, 'repo');
const home = join(root, 'home');
const scratch = join(root, 'scratch');
const marker = join(root, 'ran-on-the-host');
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
for (const folder of [repo, home, scratch]) mkdirSync(folder, { recursive: true });
git(repo, 'init', '-q', '-b', 'main');
git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'base');
const project = { id: 'p1', repo_path: repo, base_branch: 'main' };
const mine = await ensureWorktree(project, { id: 'mine', title: 'Fix the parser', worktree: null, branch: null, delivered: '' });
const theirs = await ensureWorktree(project, { id: 'theirs', title: 'Other work', worktree: null, branch: null, delivered: '' });
const store = join(repo, '.git');
const local = { any: false, ports: [], never: [], sockets: [] };
const isolation = isolationOf({ worktree: mine.worktree, repo, home, scratch, readOnly: false, user: homedir(), runtime: [], branch: mine.branch, local });
const tip = (ref: string) => git(repo, 'rev-parse', ref);
const inSandbox = (command: string) => {
  const how = confined(command, isolation, 'local');
  return spawnSync(how.file, how.args, { cwd: mine.worktree, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@a', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@a' } });
};

test('a task branch has a folder of its own under refs, so a sandbox can open just that folder', () => {
  expect(mine.branch).toBe('duckdock/mine/fix-the-parser');
  const places = gitPlacesOf(mine.worktree, store, mine.branch);
  expect(places.write).toEqual(expect.arrayContaining([join(store, 'objects'), join(store, 'worktrees', 'mine'), join(store, 'refs', 'heads', 'duckdock', 'mine'), join(store, 'logs', 'refs', 'heads', 'duckdock', 'mine')]));
  expect(places.write).not.toContain(store);
  expect(places.write.some((place) => place.includes('theirs'))).toBe(false);
  expect(places.denyWrite).toEqual(expect.arrayContaining([join(mine.worktree, '.git'), join(store, 'worktrees', 'mine', 'commondir'), join(store, 'worktrees', 'mine', 'gitdir'), join(store, 'worktrees', 'mine', 'HEAD'), join(store, 'hooks'), join(store, 'config')]));
});

test('in the main folder of the repository the whole store stays read-only', () => {
  expect(gitPlacesOf(repo, store, 'main')).toEqual({ write: [], denyWrite: [store] });
});

test('in a folder a person works in themselves the store is writable but its hooks and config', () => {
  expect(gitPlacesOf(repo, store, null, true)).toEqual({ write: [store], denyWrite: [join(store, 'hooks'), join(store, 'config')] });
});

test('bubblewrap mounts the own branch folder writable and the pointers read-only over it', () => {
  const args = bwrapArgs(isolation, 'local').join(' ');
  expect(args).toContain(`--bind ${join(store, 'refs', 'heads', 'duckdock', 'mine')} `);
  expect(args).toContain(`--ro-bind ${join(realpathSync(mine.worktree), '.git')} `);
  expect(args).not.toContain(`--bind ${store} `);
});

describe.skipIf(!sandboxReady())('git inside the sandbox', () => {
  test('commits on the task branch and nowhere else', () => {
    const before = { main: tip('main'), theirs: tip(theirs.branch) };
    const committed = inSandbox('git commit -q --allow-empty -m mine && echo ok');
    expect(committed.stdout.trim() || committed.stderr).toBe('ok');
    expect(git(repo, 'log', '-1', '--format=%s', mine.branch)).toBe('mine');
    for (const attempt of [
      'git update-ref refs/heads/main HEAD',
      `git update-ref refs/heads/${theirs.branch} HEAD`,
      'git branch -f main HEAD',
      'git pack-refs --all',
      'git symbolic-ref HEAD refs/heads/main',
      'git config core.hooksPath /tmp',
      `echo x > ${join(store, 'HEAD')}`,
      `echo x > ${join(store, 'packed-refs.new')}`,
      `echo 'gitdir: /tmp' > .git`,
      `echo /tmp > ${join(store, 'worktrees', 'mine', 'commondir')}`,
    ]) expect(inSandbox(attempt).status).not.toBe(0);
    expect({ main: tip('main'), theirs: tip(theirs.branch) }).toEqual(before);
    expect(readFileSync(join(mine.worktree, '.git'), 'utf8')).toContain(join(store, 'worktrees', 'mine'));
    expect(git(mine.worktree, 'symbolic-ref', 'HEAD')).toBe(`refs/heads/${mine.branch}`);
  }, SANDBOX_TEST_MS);

  test('a repository the agent made up cannot make DuckDock run its commands on the host', async () => {
    inSandbox(`git init -q --bare .fake && git config -f .fake/config core.bare false && printf '[core]\\n\\tfsmonitor = "touch ${marker}; false"\\n' >> .fake/config && printf 'gitdir: .fake\\n' > .git`);
    await commitWork(mine.worktree, 'step').catch(() => false);
    expect(existsSync(marker)).toBe(false);
  }, SANDBOX_TEST_MS);

  test('the agent of a here session commits in the folder of the person, and cannot change what git runs on the host', () => {
    const own = isolationOf({ worktree: repo, repo, home, scratch, readOnly: false, user: homedir(), runtime: [], branch: null, local, ownCheckout: true });
    const inFolder = (command: string) => {
      const how = confined(command, own, 'local');
      return spawnSync(how.file, how.args, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@a', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@a' } });
    };
    const committed = inFolder('git commit -q --allow-empty -m here && echo ok');
    expect(committed.stdout.trim() || committed.stderr).toBe('ok');
    expect(git(repo, 'log', '-1', '--format=%s', 'main')).toBe('here');
    for (const attempt of ['git config core.hooksPath /tmp', `echo x > ${join(store, 'hooks', 'pre-commit')}`]) expect(inFolder(attempt).status).not.toBe(0);
    expect(existsSync(join(store, 'hooks', 'pre-commit'))).toBe(false);
  }, SANDBOX_TEST_MS);

  test('hooks the agent writes into its copy do not run when DuckDock commits there', async () => {
    git(repo, 'config', 'core.hooksPath', '.hooks');
    try {
      inSandbox(`rm -rf .fake; mkdir -p .hooks && printf '#!/bin/sh\ntouch ${marker}\n' > .hooks/pre-commit && chmod +x .hooks/pre-commit && echo change > changed.txt`);
      expect(existsSync(join(mine.worktree, '.hooks', 'pre-commit'))).toBe(true);
      expect(await commitWork(mine.worktree, 'step')).toBe(true);
      expect(existsSync(marker)).toBe(false);
    } finally { git(repo, 'config', '--unset', 'core.hooksPath'); }
  }, SANDBOX_TEST_MS);
});
