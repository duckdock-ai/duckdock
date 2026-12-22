import { expect, test } from 'bun:test';
import { realpathSync } from 'node:fs';
import { getConnection, listAgents, listConnections, setConnection } from '../src/db.js';
import { hereOpen } from '../src/here/hereCommands.js';
import { run } from '../src/platform/command.js';
import { repository } from './kit/git.js';
import { claudeCodeConnection } from './kit/connections.js';

claudeCodeConnection();

const operator = { kind: 'operator' } as const;

test('opening a folder session for an agent that follows its connection makes no model call', async () => {
  const first = listConnections()[0];
  if (!first) throw new Error('no connection');
  setConnection(first.id, { checked: null, ok: 0 });
  const agent = listAgents().find((a) => a.read_only !== 1);
  expect(agent?.runtime).toBe('');
  const repo = realpathSync(repository({ 'a.ts': 'one\n' }));
  const opened = await run(hereOpen, { folder: repo }, operator);
  expect(getConnection(first.id)?.checked).toBeNull();
  expect(opened.session.runtime).not.toBe('');
  expect(opened.session.connection).toBe(first.name);
});
