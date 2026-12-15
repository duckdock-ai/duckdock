import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bwrapArgs } from '../src/agents/adapters/duckdock/linuxSandbox.js';
import { confined, sandboxReady, seatbeltProfile } from '../src/agents/adapters/duckdock/sandbox.js';
import { isolationOf } from '../src/flows/policy.js';

const HIDDEN_FOLDERS = 1200;
const MOST_PROFILE_ENTRIES = 64;
const MOST_BWRAP_ARGUMENTS = 256;
const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-size-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const user = join(base, 'user');
const duck = join(user, '.duckdock');
const repo = join(user, 'projects', 'app');
const worktree = join(duck, 'worktrees', 'app', 't1');
const scratch = join(duck, 'scratch', 't1');
const outside = join(base, 'outside');
for (const folder of [repo, worktree, scratch, outside, join(user, '.bun'), join(user, 'Library', 'Caches')]) mkdirSync(folder, { recursive: true });
for (let i = 0; i < HIDDEN_FOLDERS; i += 1) {
  mkdirSync(join(user, `.hidden-${i}`));
  writeFileSync(join(user, `.hidden-${i}`, 'secret.txt'), 'secret');
}
for (let i = 0; i < HIDDEN_FOLDERS; i += 1) mkdirSync(join(user, 'Library', `Part ${i}`));
writeFileSync(join(user, 'Library', 'Part 7', 'secret.txt'), 'secret');
writeFileSync(join(outside, 'secret.txt'), 'secret');
symlinkSync(outside, join(user, 'shortcut'));
writeFileSync(join(user, '.bun', 'tool.txt'), 'tool');
writeFileSync(join(worktree, 'file.txt'), 'one\ntwo\n');
writeFileSync(join(duck, 'duckdock.db'), 'db');
writeFileSync(join(repo, 'README.md'), 'readme');

const isolation = isolationOf({ worktree, repo, home: duck, scratch, readOnly: false, user, runtime: [], branch: null, local: { any: false, ports: [], never: [], sockets: [] } });
const inSandbox = (command: string) => {
  const how = confined(command, isolation, 'local');
  return spawnSync(how.file, how.args, { cwd: worktree, encoding: 'utf8' });
};

test('the seatbelt profile and the bubblewrap arguments stay small however many folders the home holds', () => {
  expect(isolation.denyRead.length).toBeGreaterThan(HIDDEN_FOLDERS);
  expect(seatbeltProfile(isolation, 'local').values.length).toBeLessThan(MOST_PROFILE_ENTRIES);
  expect(bwrapArgs(isolation, 'local').length).toBeLessThan(MOST_BWRAP_ARGUMENTS);
});

test.if(sandboxReady())('every hidden folder stays unreadable with the small profile', () => {
  expect(inSandbox(`cat ${join(user, '.hidden-0', 'secret.txt')}`).status).not.toBe(0);
  expect(inSandbox(`cat ${join(user, `.hidden-${HIDDEN_FOLDERS - 1}`, 'secret.txt')}`).status).not.toBe(0);
  expect(inSandbox(`cat '${join(user, 'Library', 'Part 7', 'secret.txt')}'`).status).not.toBe(0);
  expect(inSandbox(`cat ${join(duck, 'duckdock.db')}`).status).not.toBe(0);
  expect(inSandbox(`cat ${join(user, 'shortcut', 'secret.txt')}`).status).not.toBe(0);
  expect(inSandbox(`cat ${join(outside, 'secret.txt')}`).status).not.toBe(0);
  expect(inSandbox(`cat ${join(repo, 'README.md')}`).status).not.toBe(0);
});

test.if(sandboxReady())('a folder made in the home after the run started is hidden too', () => {
  mkdirSync(join(user, '.later'));
  writeFileSync(join(user, '.later', 'secret.txt'), 'secret');
  expect(inSandbox(`cat ${join(user, '.later', 'secret.txt')}`).status).not.toBe(0);
});

test.if(sandboxReady())('the working copy, the folders above it and the kept tool places stay reachable', () => {
  const counted = inSandbox('wc -l file.txt');
  expect(counted.status).toBe(0);
  expect(counted.stdout).toContain('2');
  expect(inSandbox(`ls ${user} > /dev/null && ls ${join(duck, 'worktrees')} > /dev/null`).status).toBe(0);
  expect(inSandbox(`cat ${join(user, '.bun', 'tool.txt')}`).status).toBe(0);
  expect(inSandbox(`touch ${join(scratch, 'made.txt')} && touch made.txt`).status).toBe(0);
});
