import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guard, hiddenAround, realOf } from '../src/flows/policy.js';

const base = mkdtempSync(join(tmpdir(), 'duckdock-sandbox-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const home = join(base, 'home');
const worktree = join(home, 'worktrees', 'p1', 't1');
const other = join(home, 'worktrees', 'p1', 't2');
for (const folder of [worktree, other, join(home, 'backups'), join(home, 'plugins')]) mkdirSync(folder, { recursive: true });
for (const file of ['duckdock.db', 'local.key']) writeFileSync(join(home, file), '');
const linked = join(base, 'linked');
symlinkSync(home, linked);

test('the sandbox hides everything around the task copy but leaves the folders above it passable', () => {
  const hidden = hiddenAround(home, [worktree]);
  const at = realOf(home);
  expect(hidden).toEqual(expect.arrayContaining([join(at, 'duckdock.db'), join(at, 'local.key'), join(at, 'backups'), join(at, 'plugins'), realOf(other)]));
  expect(hidden).not.toContain(at);
  expect(hidden).not.toContain(join(at, 'worktrees'));
  expect(hidden).not.toContain(realOf(worktree));
});

test('a worktree reached through a symbolic link still accepts edits inside it and refuses them outside', () => {
  const at = { cwd: join(linked, 'worktrees', 'p1', 't1'), readOnly: false, hosts: null };
  expect(guard(at, 'Write', { file_path: join(realOf(worktree), 'a.ts') }).allow).toBe(true);
  expect(guard(at, 'Write', { file_path: 'b.ts' }).allow).toBe(true);
  expect(guard(at, 'Write', { file_path: join(other, 'c.ts') }).allow).toBe(false);
});
