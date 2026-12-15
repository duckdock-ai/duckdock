import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guard, isolationOf } from '../src/flows/policy.js';
import { confined, sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-home-reads-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const user = join(base, 'user');
const duck = join(user, '.duckdock');
const repo = join(user, 'projects', 'app');
const worktree = join(duck, 'worktrees', 'app', 't1');
const scratch = join(base, 'scratch');
const secret = join(user, 'reference', 'other', 'secret.txt');
const cache = join(user, '.bun', 'install', 'cache', 'pkg.txt');
const session = join(user, '.claude', 'projects', 'run', 'tool-results', 'out.txt');
const history = join(user, '.claude', 'projects', 'someone-else', 'chat.jsonl');
for (const file of [secret, cache, session, history, join(repo, 'README.md')]) {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, 'x');
}
mkdirSync(scratch, { recursive: true });
mkdirSync(join(user, 'Odd\\Name'), { recursive: true });
const git = (cwd: string, ...args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' });
git(repo, 'init', '-q', '-b', 'main');
git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'start');
git(repo, 'worktree', 'add', '-q', worktree);
mkdirSync(join(worktree, 'node_modules', 'lib'), { recursive: true });
writeFileSync(join(worktree, 'node_modules', 'lib', 'index.js'), 'x');

const isolation = isolationOf({ worktree, repo, home: duck, scratch, readOnly: false, user, runtime: [join(user, '.claude', 'projects', 'run')], branch: null, local: { any: false, ports: [], never: [], sockets: [] } });
const inSandbox = (command: string) => {
  const how = confined(command, isolation, 'local');
  return spawnSync(how.file, how.args, { cwd: worktree, encoding: 'utf8' });
};

test.if(sandboxReady())('a sandboxed command cannot read a folder beside the project in the home folder', () => {
  expect(inSandbox(`cat ${secret}`).status).not.toBe(0);
  expect(inSandbox(`ls ${join(user, 'reference')}`).status).not.toBe(0);
  expect(inSandbox(`cat ${join(repo, 'README.md')}`).status).not.toBe(0);
  expect(inSandbox(`cat ${history}`).status).not.toBe(0);
});

test.if(sandboxReady())('the working copy, git, packages, tool caches and the runtime session stay readable', () => {
  expect(inSandbox('cat node_modules/lib/index.js').status).toBe(0);
  expect(inSandbox('git status --short').status).toBe(0);
  expect(inSandbox('git log --oneline -1').stdout).toContain('start');
  expect(inSandbox(`cat ${cache}`).status).toBe(0);
  expect(inSandbox(`cat ${session}`).status).toBe(0);
  expect(inSandbox('bun --version').status).toBe(0);
});

test('a name with a backslash in the home folder neither breaks the checks nor opens the folder', () => {
  const at = { cwd: worktree, readOnly: false, hosts: null, unreadable: isolation.denyRead };
  expect(isolation.denyRead).toContain(join(user, 'Odd\\Name'));
  expect(guard(at, 'Read', { file_path: join(worktree, 'node_modules', 'lib', 'index.js') }).allow).toBe(true);
  expect(guard(at, 'Read', { file_path: join(user, 'Odd\\Name') }).allow).toBe(false);
  expect(() => confined('true', isolation, 'local')).not.toThrow();
});

test('the file tools of a run refuse paths the sandbox hides and keep those it leaves', () => {
  const at = { cwd: worktree, readOnly: false, hosts: null, unreadable: isolation.denyRead };
  expect(guard(at, 'Read', { file_path: secret }).allow).toBe(false);
  expect(guard(at, 'Grep', { pattern: 'x', path: join(user, 'reference') }).allow).toBe(false);
  expect(guard(at, 'Glob', { pattern: `${join(user, 'reference')}/**/*.txt` }).allow).toBe(false);
  expect(guard(at, 'Read', { file_path: join(worktree, 'node_modules', 'lib', 'index.js') }).allow).toBe(true);
  expect(guard(at, 'Read', { file_path: session }).allow).toBe(true);
  expect(guard(at, 'Glob', { pattern: 'src/**/*.ts' }).allow).toBe(true);
  expect(guard(at, 'Grep', { pattern: 'x' }).allow).toBe(true);
});
