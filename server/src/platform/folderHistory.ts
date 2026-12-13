import { appendFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { git, inTurn } from './gitRun.js';
import { m } from './i18n.js';
import { isShadowed, SHADOWS, shadowOf } from './shadow.js';

const MAX_FILES = 50_000;
const MAX_FILE_BYTES = 10_485_760;
const FIRST_BRANCH = 'main';
export const FOLDER_KEY = 'duckdock.folder';
const KEEPER = { name: 'DuckDock', email: 'duckdock@localhost' };
const LEFT_OUT = ['node_modules/', '.venv/', 'venv/', '__pycache__/', 'dist/', 'build/', 'target/', '.next/', '.cache/', '.DS_Store', '.env', '.env.*', '*.log', '*.pem', '*.key'];
const EXCLUDE_FILE = join('info', 'exclude');

function tooBroad(folder: string): boolean {
  const home = resolve(homedir());
  return folder === home || home.startsWith(folder.endsWith(sep) ? folder : folder + sep);
}

const listed = (out: string) => out.split('\0').filter(Boolean);

async function leaveOutLarge(folder: string): Promise<void> {
  const large = listed(await git(folder, 'diff', '--cached', '--name-only', '-z', '--diff-filter=AM'))
    .filter((name) => { try { return statSync(join(folder, name)).size > MAX_FILE_BYTES; } catch { return false; } });
  if (!large.length) return;
  await git(folder, 'rm', '--cached', '--quiet', '--', ...large);
  appendFileSync(join(shadowOf(folder), EXCLUDE_FILE), large.map((name) => `/${name}\n`).join(''));
}

async function keep(folder: string, message: string, first = false): Promise<void> {
  await git(folder, 'add', '-A');
  await leaveOutLarge(folder);
  const staged = listed(await git(folder, 'diff', '--cached', '--name-only', '-z'));
  if (staged.length > MAX_FILES) throw new Error(m().folderTooLarge(MAX_FILES));
  if (staged.length || first) await git(folder, 'commit', '--quiet', '--allow-empty', '-m', message);
}

export async function startHistory(path: string): Promise<void> {
  const folder = resolve(path);
  if (!existsSync(folder)) throw new Error(m().folderNotFound(folder));
  if (tooBroad(folder)) throw new Error(m().folderTooBroad);
  if (isShadowed(folder)) return;
  const store = shadowOf(folder);
  const making = `${store}.making`;
  mkdirSync(SHADOWS, { recursive: true });
  rmSync(making, { recursive: true, force: true });
  await git(SHADOWS, 'init', '--quiet', '--bare', '-b', FIRST_BRANCH, making);
  for (const [key, value] of [['user.name', KEEPER.name], ['user.email', KEEPER.email], ['commit.gpgsign', 'false'], ['core.hooksPath', '/dev/null'], [FOLDER_KEY, folder]] as const) await git(making, 'config', key, value);
  writeFileSync(join(making, EXCLUDE_FILE), LEFT_OUT.map((line) => `${line}\n`).join(''));
  renameSync(making, store);
  try {
    await keep(folder, m().folderKept, true);
  } catch (e) {
    rmSync(store, { recursive: true, force: true });
    throw e;
  }
}

export async function keepFolder(repo: string): Promise<void> {
  if (!isShadowed(repo)) return;
  const folder = resolve(repo);
  await inTurn(folder, () => keep(folder, m().folderKept));
}
