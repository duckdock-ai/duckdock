import { afterAll, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { platform } from 'node:os';
import { join } from 'node:path';
import { bwrapReady } from '../src/agents/adapters/duckdock/linuxSandbox.js';
import { confined } from '../src/agents/adapters/duckdock/sandbox.js';
import { isolationOf } from '../src/flows/policy.js';
import { runProgram } from './kit/process.js';
import { scratch as scratchFolder } from './kit/temp.js';

const SANDBOX_TEST_MS = 30_000;
const base = realpathSync(scratchFolder('looked-up'));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const user = join(base, 'user');
const duckdock = join(base, 'duckdock');
const scratch = join(base, 'scratch');
const work = join(user, 'projects', 'app');
const caches = join(scratch, 'bun-cache');
const TOKEN = 'npm-token-in-the-home';

for (const folder of [join(work, 'dep'), duckdock, caches, join(user, 'keys')]) mkdirSync(folder, { recursive: true });
writeFileSync(join(user, 'package.json'), JSON.stringify({ name: 'stray-in-the-home' }));
writeFileSync(join(user, 'bun.lock'), '{}');
writeFileSync(join(user, '.npmrc'), `//registry.npmjs.org/:_authToken=${TOKEN}\n`);
writeFileSync(join(user, 'keys', 'id'), TOKEN);
symlinkSync(join(user, 'keys', 'id'), join(user, 'go.mod'));
writeFileSync(join(work, 'dep', 'package.json'), JSON.stringify({ name: 'dep', version: '1.0.0', scripts: { postinstall: 'touch ran-after-install' } }));
writeFileSync(join(work, 'package.json'), JSON.stringify({ name: 'app', version: '1.0.0', dependencies: { dep: 'file:./dep' }, trustedDependencies: ['dep'] }));

const isolation = isolationOf({ worktree: work, repo: work, home: duckdock, scratch, readOnly: false, user, runtime: [], branch: null, local: { any: false, ports: [], never: [], sockets: [] } });
const shell = (command: string) => {
  const how = confined(command, isolation, 'local');
  return runProgram([how.file, ...how.args], { cwd: work, env: { PATH: process.env.PATH, HOME: user, TMPDIR: scratch, BUN_INSTALL_CACHE_DIR: caches } });
};

test('the project files a tool looks up in the folders above the working copy are kept readable, and nothing else there', () => {
  expect(isolation.shut?.kept).toContain(join(user, 'package.json'));
  expect(isolation.shut?.kept).toContain(join(user, 'bun.lock'));
  expect(isolation.shut?.kept).not.toContain(join(user, '.npmrc'));
  expect(isolation.shut?.kept).not.toContain(join(user, 'go.mod'));
  expect(isolation.denyRead).toContain(join(user, '.npmrc'));
});

describe.skipIf(!(platform() === 'darwin' || (platform() === 'linux' && bwrapReady())))('a sandboxed install under a home that holds a package.json', () => {
  test('passes, runs the lifecycle script of a dependency, and the token beside the package.json stays unreadable', () => {
    const install = shell(`${process.execPath} install`);
    expect({ status: install.status, said: install.stdout + install.stderr }).toMatchObject({ status: 0 });
    expect(existsSync(join(work, 'node_modules', 'dep', 'ran-after-install'))).toBe(true);
    const token = shell(`cat ${join(user, '.npmrc')} ${join(user, 'go.mod')} ${join(user, 'keys', 'id')}`);
    expect(token.status).not.toBe(0);
    expect(token.stdout).not.toContain(TOKEN);
  }, SANDBOX_TEST_MS);
});
