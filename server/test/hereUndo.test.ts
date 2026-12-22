import { expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/platform/command.js';
import { getHereSession } from '../src/db.js';
import { hereOpen, hereTurnChanges, hereUndo } from '../src/here/hereCommands.js';
import { beginTurn, endTurn } from '../src/here/hereState.js';
import { keepTurnStart } from '../src/here/turnUndo.js';
import { git, repository } from './kit/git.js';
import { claudeCodeConnection } from './kit/connections.js';

claudeCodeConnection();

const operator = { kind: 'operator' } as const;

async function opened(folder: string) {
  const now = await run(hereOpen, { folder }, operator);
  const session = getHereSession(now.session.id);
  if (!session) throw new Error('no session');
  return session;
}

test('undo puts back what the last turn changed and keeps what the person had changed before it', async () => {
  const repo = realpathSync(repository({ 'a.ts': 'one\n', 'b.ts': 'two\n', 'c.ts': 'three\n' }));
  writeFileSync(join(repo, 'mine.ts'), 'the person\'s own work\n');
  writeFileSync(join(repo, 'c.ts'), 'three, edited by the person\n');
  const statusBefore = git(repo, 'status', '--porcelain');
  const session = await opened(repo);
  await keepTurnStart(session);
  writeFileSync(join(repo, 'a.ts'), 'one, changed by the agent\n');
  rmSync(join(repo, 'b.ts'));
  writeFileSync(join(repo, 'new.ts'), 'made by the agent\n');

  const changes = await run(hereTurnChanges, { id: session.id }, operator);
  expect(changes.map((one) => [one.path, one.kind])).toEqual([['a.ts', 'modified'], ['b.ts', 'deleted'], ['new.ts', 'added']]);

  await run(hereUndo, { id: session.id }, operator);
  expect(readFileSync(join(repo, 'a.ts'), 'utf8')).toBe('one\n');
  expect(readFileSync(join(repo, 'b.ts'), 'utf8')).toBe('two\n');
  expect(existsSync(join(repo, 'new.ts'))).toBe(false);
  expect(readFileSync(join(repo, 'c.ts'), 'utf8')).toBe('three, edited by the person\n');
  expect(readFileSync(join(repo, 'mine.ts'), 'utf8')).toBe('the person\'s own work\n');
  expect(git(repo, 'status', '--porcelain')).toBe(statusBefore);
  expect(await run(hereTurnChanges, { id: session.id }, operator)).toEqual([]);
});

test('a plain folder without git can undo its last turn too, and nothing is undone while the agent works', async () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-plain-')));
  writeFileSync(join(folder, 'notes.md'), 'first\n');
  const session = await opened(folder);
  await keepTurnStart(session);
  writeFileSync(join(folder, 'notes.md'), 'rewritten\n');
  beginTurn(session.id);
  try {
    await expect(Promise.resolve().then(() => run(hereUndo, { id: session.id }, operator))).rejects.toThrow();
  } finally { endTurn(session.id); }
  await run(hereUndo, { id: session.id }, operator);
  expect(readFileSync(join(folder, 'notes.md'), 'utf8')).toBe('first\n');
});
