import { copyFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { HereSession } from '../db.js';
import { asDuckDock, git, gitPlacing, gitWith } from '../platform/gitRun.js';
import type { TurnChange } from './here.shared.js';

const NUL = '\0';
const TURN_REF = 'refs/duckdock/here/';
const refOf = (session: Pick<HereSession, 'id'>) => `${TURN_REF}${session.id}`;
const KINDS: Record<string, TurnChange['kind']> = { A: 'added', D: 'deleted' };

async function topOf(folder: string): Promise<string> {
  return (await git(folder, 'rev-parse', '--show-toplevel')).trim();
}

async function treeOf(folder: string): Promise<string> {
  const index = join(tmpdir(), `duckdock-turn-${randomUUID()}`);
  const real = (await git(folder, 'rev-parse', '--git-path', 'index')).trim();
  const realIndex = isAbsolute(real) ? real : join(folder, real);
  if (existsSync(realIndex)) copyFileSync(realIndex, index);
  try {
    const own = { GIT_INDEX_FILE: index };
    await gitPlacing(folder, own, ['add', '-A', '--', '.']);
    return (await gitWith(folder, own, ['write-tree'])).trim();
  } finally {
    rmSync(index, { force: true });
  }
}

export async function keepTurnStart(session: Pick<HereSession, 'id' | 'folder'>): Promise<void> {
  const tree = await treeOf(session.folder);
  const commit = (await gitWith(session.folder, asDuckDock, ['commit-tree', tree, '-m', refOf(session)])).trim();
  await git(session.folder, 'update-ref', refOf(session), commit);
}

async function startOf(session: Pick<HereSession, 'id' | 'folder'>): Promise<string> {
  return (await git(session.folder, 'rev-parse', '--verify', '--quiet', refOf(session)).catch(() => '')).trim();
}

export async function turnChanges(session: Pick<HereSession, 'id' | 'folder'>): Promise<TurnChange[]> {
  const start = await startOf(session);
  if (!start) return [];
  const listed = (await git(session.folder, 'diff', '--no-renames', '--name-status', '-z', start, await treeOf(session.folder))).split(NUL).filter(Boolean);
  const changes: TurnChange[] = [];
  for (let at = 0; at + 1 < listed.length; at += 2) changes.push({ path: listed[at + 1] ?? '', kind: KINDS[listed[at] ?? ''] ?? 'modified' });
  return changes;
}

export async function undoTurn(session: Pick<HereSession, 'id' | 'folder'>): Promise<TurnChange[]> {
  const start = await startOf(session);
  const changes = await turnChanges(session);
  const top = await topOf(session.folder);
  for (const change of changes.filter((one) => one.kind === 'added')) rmSync(join(top, change.path), { force: true });
  const back = changes.filter((one) => one.kind !== 'added').map((one) => `:(top,literal)${one.path}`);
  if (back.length) await git(session.folder, 'restore', `--source=${start}`, '--worktree', '--', ...back);
  if (start) await git(session.folder, 'update-ref', '-d', refOf(session));
  return changes;
}
