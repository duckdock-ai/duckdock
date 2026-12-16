import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { confined, sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { guard, isolationOf, nodeCredentials, runTemp } from '../src/flows/policy.js';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-node-credentials-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const user = join(base, 'user');
const brew = join(base, 'brew');
const work = join(base, 'work');
const secrets = [
  join(user, '.nvm', '.npmrc'),
  join(user, '.nvm', 'versions', 'node', 'v20.1.0', 'etc', 'npmrc'),
  join(user, '.nvm', 'versions', 'node', 'v22.3.0', 'lib', 'node_modules', 'npm', 'npmrc'),
  join(user, '.volta', 'tools', 'image', 'node', '18.20.0', 'etc', 'npmrc'),
  join(user, '.fnm', 'node-versions', 'v21.0.0', 'installation', 'etc', 'npmrc'),
  join(user, '.asdf', 'installs', 'nodejs', '20.11.0', 'etc', 'npmrc'),
  join(user, '.yarn', '.yarnrc.yml'),
  join(user, '.yarn', '.yarnrc'),
  join(user, '.bun', '.bunfig.toml'),
  join(user, 'Library', 'pnpm', 'auth.json'),
  join(brew, 'etc', 'npmrc'),
];
const homeTokens = [join(user, '.bunfig.toml'), join(user, '.yarnrc')];
const ordinary = [join(user, '.nvm', 'versions', 'node', 'v20.1.0', 'bin', 'tool.js'), join(user, '.nvm', 'nvm.sh')];
for (const file of [...secrets, ...homeTokens, ...ordinary]) { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, ordinary.includes(file) ? 'ordinary' : '//registry.npmjs.org/:_authToken=secret'); }
mkdirSync(work, { recursive: true });
spawnSync('git', ['init', '-q', work]);

const env = runTemp(join(base, 'scratch'));
const place = { worktree: work, repo: work, home: join(base, 'data'), scratch: env.TMPDIR ?? '', readOnly: false, user, runtime: [], branch: null, local: { any: false, ports: [], never: [], sockets: [] } };
const isolation = isolationOf({ ...place, nodePrefixes: [brew] });
const at = { cwd: work, readOnly: false, hosts: null, unreadable: isolation.denyRead, ...(isolation.shut ? { shut: isolation.shut } : {}) };
const inSandbox = (command: string) => {
  const how = confined(command, isolation, 'local');
  return spawnSync(how.file, how.args, { cwd: work, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: user, ...env } });
};

test('the npm, pnpm and yarn credentials of Node version managers and system prefixes are found by name', () => {
  expect(nodeCredentials(user, [brew]).sort()).toEqual([...secrets].sort());
});

test('the file tools of a run refuse those credentials and still read the rest of the tool places', () => {
  for (const file of secrets) expect([file, guard(at, 'Read', { file_path: file }).allow]).toEqual([file, false]);
  for (const file of ordinary) expect([file, guard(at, 'Read', { file_path: file }).allow]).toEqual([file, true]);
});

test.if(sandboxReady())('a sandboxed command cannot read those credentials and still reads the rest of the tool places', () => {
  for (const file of secrets) expect([file, inSandbox(`cat '${file}'`).stdout]).toEqual([file, '']);
  for (const file of ordinary) expect([file, inSandbox(`cat '${file}'`).stdout]).toEqual([file, 'ordinary']);
});

test('the bun and Yarn 1 settings in the home folder, which can hold registry tokens, are closed like ~/.npmrc', () => {
  for (const file of homeTokens) expect([file, guard(at, 'Read', { file_path: file }).allow]).toEqual([file, false]);
});

test.if(sandboxReady())('a sandboxed command cannot read the bun and Yarn 1 settings of the home folder', () => {
  for (const file of homeTokens) expect([file, inSandbox(`cat '${file}'`).stdout]).toEqual([file, '']);
});

test.if(sandboxReady())('bun still installs in the sandbox with the bun settings of the home folder closed', () => {
  writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'closed-settings', private: true }));
  const ran = inSandbox(`'${process.execPath}' install`);
  expect([ran.status, ran.stderr]).toEqual([0, expect.not.stringContaining('bunfig')]);
});
