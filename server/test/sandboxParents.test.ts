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

function placed(hiddenParent: string) {
  const parent = join(user, hiddenParent);
  const work = join(parent, 'work');
  for (const folder of [work, join(parent, 'keys'), duckdock, scratch]) mkdirSync(folder, { recursive: true });
  writeFileSync(join(parent, 'keys', 'id'), 'secret');
  const isolation = isolationOf({ worktree: work, repo: work, home: duckdock, scratch, readOnly: false, user, runtime: [], branch: null, local: { any: false, ports: [], never: [] } });
  return { work, sibling: join(parent, 'keys'), isolation };
}

describe.each(PLACES)('a working folder inside the hidden place %s', (hiddenParent) => {
  const { work, sibling, isolation } = placed(hiddenParent);

  test('keeps the folders that hold it passable and hides what lies beside it', () => {
    expect(isolation.denyRead.filter((one) => holds(one, work))).toEqual([]);
    expect(isolation.denyRead).toContain(sibling);
    expect(isolation.denyRead).toContain(join(user, '.aws'));
  });

  test('bubblewrap masks no folder above a writable one', () => {
    const args = bwrapArgs(isolation, 'local', false);
    const masked = args.flatMap((arg, i) => (arg === '--tmpfs' ? [args[i + 1] ?? ''] : []));
    const writable = args.flatMap((arg, i) => (arg === '--bind' ? [args[i + 1] ?? ''] : []));
    expect(writable).toContain(work);
    expect(masked.filter((one) => writable.some((path) => holds(one, path)))).toEqual([]);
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
