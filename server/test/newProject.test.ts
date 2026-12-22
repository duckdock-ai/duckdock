import { afterAll, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { projectCreate } from '../src/admin/projectSetup.js';
import { greetingOf } from '../src/chat/projectGreeting.js';
import { currentConversation, getProject, queuedInputs } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import { run } from '../src/platform/command.js';
import { placeInside } from '../src/platform/pathGuard.js';
import { keepContextFiles, recentRepos, workspaceKind } from '../src/projects/sources.js';
import { git, repository } from './kit/git.js';
import { scratch } from './kit/temp.js';

const operator = { kind: 'operator' } as const;
const repos: string[] = [];
afterAll(() => { for (const repo of repos) rmSync(repo, { recursive: true, force: true }); });
const base64 = (text: string) => Buffer.from(text).toString('base64');
const committed = (folder: string) => git(folder, 'ls-files').split('\n').filter(Boolean);

test('a project made from a name and files alone keeps them in its own folder, committed for tasks and knowledge', async () => {
  const project = await run(projectCreate, { name: 'Market study', files: [{ path: 'notes/brief.md', data: base64('# Brief\n') }, { path: 'orders.csv', data: base64('id,total\n1,42\n') }] }, operator);
  expect(project.name).toBe('Market study');
  expect(workspaceKind(project.repo_path)).toBe('own');
  expect(readFileSync(join(project.repo_path, 'notes/brief.md'), 'utf8')).toBe('# Brief\n');
  expect(committed(project.repo_path).sort()).toEqual(['notes/brief.md', 'orders.csv']);
});

test('a project with nothing given is still made: a name is enough', async () => {
  const project = await run(projectCreate, { name: 'Just a goal', goal: 'Plan the launch' }, operator);
  expect(workspaceKind(project.repo_path)).toBe('own');
});

test('files go only into a project DuckDock keeps; with a linked folder they are refused', async () => {
  const repo = repository({ 'README.md': 'x\n' });
  repos.push(repo);
  await expect(run(projectCreate, { repo_path: repo, files: [{ path: 'a.txt', data: base64('a') }] }, operator)).rejects.toThrow('linked folder');
});

test('a file cannot be placed outside the project folder or into its git data', async () => {
  await expect(run(projectCreate, { name: 'Escape', files: [{ path: '../outside.txt', data: base64('a') }] }, operator)).rejects.toThrow('cannot be placed');
  await expect(run(projectCreate, { name: 'Hooks', files: [{ path: '.git/hooks/pre-commit', data: base64('a') }] }, operator)).rejects.toThrow('cannot be placed');
});

test('git data is refused however its name is spelled, and nothing a file sets runs', async () => {
  const marker = join(scratch('ran'), 'ran');
  repos.push(dirname(marker));
  const config = base64(`[core]\n\tfsmonitor = "touch ${marker}; false"\n`);
  for (const path of ['.GIT/config', '.Git/config', '.git\\config', 'notes\\..\\.git\\config', '.git./config', '.git /config', 'GIT~1/config', '.g‌it/config', '.git::$INDEX_ALLOCATION/config']) {
    await expect(run(projectCreate, { name: 'Spelled', files: [{ path, data: config }, { path: 'a.txt', data: base64('a') }] }, operator)).rejects.toThrow('cannot be placed');
  }
  expect(existsSync(marker)).toBe(false);
});

test('a file is not written through a link that leaves the project folder', () => {
  const folder = scratch('links');
  const outside = scratch('outside');
  repos.push(folder, outside);
  symlinkSync(outside, join(folder, 'away'));
  expect(placeInside(folder, 'away/x.txt')).toBeNull();
  expect(placeInside(folder, 'notes/x.txt')).toBe(join(folder, 'notes', 'x.txt'));
  expect(placeInside(folder, '/notes/x.txt')).toBe(join(folder, 'notes', 'x.txt'));
});

test('DuckDock commits the files it placed without running hooks or a file monitor the folder sets', async () => {
  const marker = join(scratch('ran'), 'ran');
  repos.push(dirname(marker));
  const folder = repository({ 'README.md': 'x\n' });
  repos.push(folder);
  writeFileSync(join(folder, '.git', 'hooks', 'pre-commit'), `#!/bin/sh\ntouch ${marker}\n`);
  chmodSync(join(folder, '.git', 'hooks', 'pre-commit'), 0o755);
  git(folder, 'config', 'core.fsmonitor', `touch ${marker}; false`);
  await keepContextFiles(folder, [{ path: 'brief.md', data: base64('# Brief\n') }]);
  expect(existsSync(marker)).toBe(false);
  expect(git(folder, '-c', 'core.fsmonitor=false', 'show', '--name-only', '--format=', 'HEAD')).toBe('brief.md');
});

test('every new project starts on Auto, a plain folder without git as much as a repository', async () => {
  const folder = scratch('plain-folder');
  repos.push(folder);
  writeFileSync(join(folder, 'notes.txt'), 'x\n');
  const repo = repository({ 'README.md': 'x\n' });
  repos.push(repo);
  for (const made of [await run(projectCreate, { repo_path: folder }, operator), await run(projectCreate, { repo_path: repo }, operator), await run(projectCreate, { name: 'Own' }, operator)]) {
    expect(getProject(made.id)?.permission_template).toBe('auto');
  }
});

test('a linked folder names the project after itself', async () => {
  const repo = repository({ 'README.md': 'x\n' });
  repos.push(repo);
  const project = await run(projectCreate, { repo_path: repo, greet: true }, operator);
  expect(project.name).toBe(repo.split('/').pop() ?? '');
});

test('without a working model the new project is not greeted, so its chat does not open on a failure', async () => {
  const project = await run(projectCreate, { name: 'Quiet', goal: 'Write the docs', greet: true }, operator);
  expect(queuedInputs(currentConversation(project.id, signedBy()).id)).toEqual([]);
});

test('the greeting asks the lead agent to greet the person by name, take their goal and propose first steps without starting', () => {
  const said = greetingOf({ project: { name: 'Shop', repo_path: '/work/shop' }, person: 'Eugene', goal: 'Make checkout faster', starters: [{ kind: 'tests', detail: 'bun test' }, { kind: 'agents', detail: '' }] });
  expect(said).toContain('Greet Eugene by name');
  expect(said).toContain('<goal>\nMake checkout faster\n</goal>');
  expect(said).toContain('toward their goal');
  expect(said).toContain('its check command is `bun test`; it has no AGENTS.md or CLAUDE.md yet');
  expect(said).toContain('Do not start any work');
  const plain = greetingOf({ project: { name: 'Shop', repo_path: '/work/shop' }, person: '', goal: '', starters: [] });
  expect(plain).toContain('They did not say what they want to work on.');
  expect(plain).not.toContain('toward their goal');
});

test('a usual place for code the server may not read leaves the recent repositories of the other places', () => {
  const home = scratch('home');
  repos.push(home);
  const code = join(home, 'code');
  mkdirSync(join(code, 'shop', '.git'), { recursive: true });
  const closed = join(home, 'Documents');
  mkdirSync(closed);
  chmodSync(closed, 0o000);
  try { expect(recentRepos(home).map((repo) => repo.name)).toEqual(['shop']); }
  finally { chmodSync(closed, 0o700); }
});
