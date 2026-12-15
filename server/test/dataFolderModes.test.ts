import { expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OPEN_WITHIN_MS = 60_000;
const MODE_BITS = 0o777;
const OWNER_FOLDER = 0o700;
const OWNER_FILE = 0o600;
const OPEN_FOLDER = 0o755;
const OPEN_FILE = 0o644;
const DB = join(import.meta.dir, '..', 'src', 'db.ts');

const DATABASE_FILES = ['duckdock.db', 'duckdock.db-wal', 'duckdock.db-shm'];
const present = (home: string) => DATABASE_FILES.filter((name) => existsSync(join(home, name)));
const modeOf = (path: string) => statSync(path).mode & MODE_BITS;

function openIn(home: string) {
  const ran = Bun.spawnSync([process.execPath, '-e', `const { openDatabase } = await import(${JSON.stringify(DB)}); openDatabase();`], { env: { ...process.env, DUCKDOCK_HOME: home }, stdout: 'pipe', stderr: 'pipe' });
  expect(ran.stderr.toString()).toBe('');
  expect(ran.exitCode).toBe(0);
}

test('a new data folder is closed to other users, and so are the database and its journal', () => {
  const parent = mkdtempSync(join(tmpdir(), 'duckdock-modes-'));
  const home = join(parent, 'data');
  openIn(home);
  expect(modeOf(home)).toBe(OWNER_FOLDER);
  expect(present(home)).toContain('duckdock.db');
  for (const name of present(home)) expect([name, modeOf(join(home, name))]).toEqual([name, OWNER_FILE]);
  rmSync(parent, { recursive: true, force: true });
}, OPEN_WITHIN_MS);

test('a data folder left open by an older version is closed on start, with the files in it', () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-modes-'));
  chmodSync(home, OPEN_FOLDER);
  openIn(home);
  for (const name of present(home)) chmodSync(join(home, name), OPEN_FILE);
  writeFileSync(join(home, 'listening.json'), '{}', { mode: OPEN_FILE });
  chmodSync(home, OPEN_FOLDER);
  openIn(home);
  expect(modeOf(home)).toBe(OWNER_FOLDER);
  for (const name of [...present(home), 'listening.json']) expect([name, modeOf(join(home, name))]).toEqual([name, OWNER_FILE]);
  rmSync(home, { recursive: true, force: true });
}, OPEN_WITHIN_MS);
