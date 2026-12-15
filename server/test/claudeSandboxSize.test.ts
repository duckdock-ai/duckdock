import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import type { RunSpec } from '../src/agents/adapters/types.js';
import { isolationOf, realOf } from '../src/flows/policy.js';

const HIDDEN_FOLDERS = 2400;
const MOST_ENTRIES = 64;
const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-claude-size-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const user = join(base, 'user');
const duck = join(user, '.duckdock');
const worktree = join(duck, 'worktrees', 'app', 't1');
const scratch = join(duck, 'scratch', 't1');
const kept = join(user, '.bun');
for (const folder of [worktree, scratch, kept, join(kept, 'deep')]) mkdirSync(folder, { recursive: true });
for (let i = 0; i < HIDDEN_FOLDERS; i += 1) mkdirSync(join(user, `.hidden-${i}`));
writeFileSync(join(duck, 'duckdock.db'), 'db');

const isolation = isolationOf({ worktree, repo: worktree, home: duck, scratch, readOnly: false, user, runtime: [], branch: null, local: { any: false, ports: [], never: [], sockets: [] } });
const spec: RunSpec = { cwd: worktree, prompt: '', systemPrompt: '', model: '', maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }), isolation };
const files = optionsFor(spec, turnsOf()).sandbox?.filesystem;
const holds = (folder: string, path: string) => path === folder || path.startsWith(folder + sep);

test('Claude Code gets a short read list however many folders the home holds', () => {
  expect(isolation.denyRead.length).toBeGreaterThan(HIDDEN_FOLDERS);
  expect((files?.denyRead ?? []).length + (files?.allowRead ?? []).length).toBeLessThan(MOST_ENTRIES);
});

test('every hidden entry lies under a denied place and outside every place opened again', () => {
  const denied = files?.denyRead ?? [];
  const opened = files?.allowRead ?? [];
  for (const hidden of isolation.denyRead.map(realOf)) {
    expect(denied.some((one) => holds(one, hidden))).toBe(true);
    expect(opened.filter((one) => holds(one, hidden) && !denied.some((deny) => holds(deny, hidden) && holds(one, deny) && deny !== one))).toEqual([]);
  }
  expect(opened).toContain(worktree);
  expect(opened).toContain(kept);
});
