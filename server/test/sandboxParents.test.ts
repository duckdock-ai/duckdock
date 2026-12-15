import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { platform, tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { bwrapArgs, bwrapReady } from '../src/agents/adapters/duckdock/linuxSandbox.js';
import { confined } from '../src/agents/adapters/duckdock/sandbox.js';
import { isolationOf } from '../src/flows/policy.js';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-parents-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const user = join(base, 'user');
const duckdock = join(base, 'duckdock');
const scratch = join(base, 'scratch');
const PLACES = ['.ssh', join('.config', 'gh')];
const holds = (folder: string, path: string) => path.startsWith(folder + sep);
const MOUNTS_AT_THIRD = new Set(['--bind', '--ro-bind', '--symlink']);

function placed(hiddenParent: string) {
  const parent = join(user, hiddenParent);
  const work = join(parent, 'work');
  for (const folder of [work, join(parent, 'keys'), duckdock, scratch]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(parent, 'keys', 'id'), 'secret');
  const isolation = isolationOf({ worktree: work, repo: work, home: duckdock, scratch, readOnly: false, user, runtime: [], branch: null, local: { any: false, ports: [], never: [], sockets: [] } });
  return { work, sibling: join(parent, 'keys'), isolation };
}

describe.each(PLACES)('a working folder inside the hidden place %s', (hiddenParent) => {
  const { work, sibling, isolation } = placed(hiddenParent);

  test('keeps the folders that hold it passable and hides what lies beside it', () => {
    expect(isolation.denyRead.filter((one) => holds(one, work))).toEqual([]);
    expect(isolation.denyRead).toContain(sibling);
    expect(isolation.denyRead).toContain(join(user, '.aws'));
  });

  test('bubblewrap mounts nothing over a writable folder after binding it writable', () => {
    const args = bwrapArgs(isolation, 'local', false);
    const mounts = args.flatMap((arg, i) => (arg === '--tmpfs' ? [{ flag: arg, at: args[i + 1] ?? '' }] : MOUNTS_AT_THIRD.has(arg) ? [{ flag: arg, at: args[i + 2] ?? '' }] : []));
    const writable = mounts.filter((mount) => mount.flag === '--bind').map((mount) => mount.at);
    expect(writable).toContain(work);
    for (const path of writable) expect(mounts.filter((mount) => mount.at === path || holds(mount.at, path)).at(-1)).toEqual({ flag: '--bind', at: path });
    const boundAt = (path: string) => args.findIndex((arg, i) => arg === '--bind' && args[i + 2] === path);
    const sealedAbove = (path: string) => args.flatMap((arg, i) => (arg === '--remount-ro' && holds(args[i + 1] ?? '', path) ? [i] : []));
    for (const path of writable) expect(sealedAbove(path).filter((i) => i < boundAt(path))).toEqual([]);
  });

  test.if(platform() === 'darwin' || (platform() === 'linux' && bwrapReady()))('the sandboxed shell writes and makes folders in it, and still cannot read beside it', () => {
    const shell = (command: string) => {
      const how = confined(command, isolation, 'local');
      return spawnSync(how.file, how.args, { cwd: work, encoding: 'utf8' });
    };
    expect(shell(`mkdir -p ${join(work, 'deep', 'er')} && touch ${join(work, 'deep', 'er', 'made.txt')}`).status).toBe(0);
    expect(shell(`cat ${join(sibling, 'id')}`).status).not.toBe(0);
  });
});
