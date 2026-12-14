import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hostEnv, must, sh } from './shell.js';

export const FIXTURE_COMMIT = '0656b63c3e7c74e85349649317c3e286f463c56e';
export const BASE_BRANCH = 'main';
export const PREPARE = 'bun install --frozen-lockfile';
const INSTALL_TIMEOUT_MS = 300_000;
const SHOWN_CHARS = 80;
const IDENTITY = { GIT_AUTHOR_NAME: 'eval', GIT_AUTHOR_EMAIL: 'eval@duckdock.invalid', GIT_COMMITTER_NAME: 'eval', GIT_COMMITTER_EMAIL: 'eval@duckdock.invalid' };

export const gitEnv = () => hostEnv(IDENTITY);
export const git = (repo: string, args: string[]) => must(['git', '-C', repo, ...args], { cwd: repo, env: gitEnv() });

export const fixtureSource = () => resolve(process.env.EVAL_FIXTURE_SOURCE ?? join(import.meta.dirname, '..', '..', '..'));

async function unpack(source: string, ref: string, dir: string) {
  mkdirSync(dir, { recursive: true });
  const tar = `${dir}.tar`;
  await must(['git', '-C', source, 'archive', '--format=tar', '-o', tar, ref], { cwd: source, env: gitEnv() });
  await must(['tar', '-xf', tar, '-C', dir], { cwd: dir });
  rmSync(tar, { force: true });
}

export interface Edit { file: string; from: string; to: string }

export type Source = { repo: string; commit: string } | { files: Record<string, string> };

export const pinnedSource = (): Source => ({ repo: fixtureSource(), commit: FIXTURE_COMMIT });

function writeFiles(dir: string, files: Record<string, string>) {
  for (const [file, text] of Object.entries(files)) {
    const path = join(dir, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

export function applyEdits(dir: string, edits: Edit[]) {
  for (const edit of edits) {
    const path = join(dir, edit.file);
    const text = readFileSync(path, 'utf8');
    if (!text.includes(edit.from)) throw new Error(`fixture edit does not apply to ${edit.file}: ${edit.from.slice(0, SHOWN_CHARS)}`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text.replace(edit.from, () => edit.to));
  }
}

export async function buildFixture(dir: string, edits: Edit[], source: Source = pinnedSource()): Promise<string> {
  if ('files' in source) { mkdirSync(dir, { recursive: true }); writeFiles(dir, source.files); } else await unpack(resolve(source.repo), source.commit, dir);
  applyEdits(dir, edits);
  await git(dir, ['init', '-q', '-b', BASE_BRANCH]);
  await git(dir, ['add', '-A']);
  await git(dir, ['commit', '-q', '-m', 'Fixture']);
  return (await git(dir, ['rev-parse', 'HEAD'])).trim();
}

export async function checkoutAt(repo: string, ref: string, dir: string, prepare: string): Promise<void> {
  await unpack(repo, ref, dir);
  if (prepare.trim()) await must(['sh', '-c', prepare], { cwd: dir, timeoutMs: INSTALL_TIMEOUT_MS });
}

export async function changedFiles(repo: string, from: string, to: string): Promise<string[]> {
  return (await git(repo, ['diff', '--name-only', from, to])).split('\n').filter(Boolean);
}

export async function refExists(repo: string, ref: string): Promise<boolean> {
  return (await sh(['git', '-C', repo, 'rev-parse', '--verify', '--quiet', ref], { cwd: repo, env: gitEnv() })).code === 0;
}
