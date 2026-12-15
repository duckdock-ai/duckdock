import { afterAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome, runTools } from '../src/flows/runtools.js';
import '../src/tasks/taskTools.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { searchTools } from '../src/agents/adapters/duckdock/searchTools.js';

const SECRET = 'the key of the machine';
const root = mkdtempSync(join(tmpdir(), 'duckdock-links-'));
const copy = join(root, 'copy');
const outside = join(root, 'outside');
afterAll(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(copy, 'docs'), { recursive: true });
mkdirSync(outside, { recursive: true });
writeFileSync(join(outside, 'local.key'), SECRET);
execFileSync('git', ['init', '-q'], { cwd: copy });
writeFileSync(join(copy, 'docs', 'note.txt'), 'an ordinary file');
symlinkSync(join(outside, 'local.key'), join(copy, 'key.txt'));
symlinkSync(outside, join(copy, 'linked'));
symlinkSync(join(copy, 'docs', 'note.txt'), join(copy, 'near.txt'));

const tool = (name: string) => { const found = runTools().find((one) => one.name === name); if (!found) throw new Error(name); return found; };
const context = (): ToolContext => ({ projectId: 'p1', taskId: null, author: 'Worker', readOnly: false, role: 'work', outcome: emptyOutcome(), worktree: copy });

test('attach_file does not follow a link out of the working copy', async () => {
  const ctx = context();
  expect(await tool('attach_file').run({ path: 'key.txt' }, ctx)).toContain('inside the working copy');
  expect(await tool('attach_file').run({ path: 'linked/local.key' }, ctx)).toContain('inside the working copy');
  expect(ctx.outcome.files).toEqual([]);
  expect(await tool('attach_file').run({ path: 'near.txt' }, ctx)).toContain('Attached');
});

test('Grep without ripgrep does not read through a link out of the working copy', async () => {
  const grep = searchTools(scopeOf(copy, [], mkdtempSync(join(root, 'scratch-'))), async () => null).find((one) => one.name === 'Grep');
  if (!grep) throw new Error('Grep');
  const answer = await grep.run(grep.input.parse({ pattern: 'key|ordinary', output_mode: 'content' }), new AbortController().signal);
  expect(answer.text).not.toContain(SECRET);
  expect(answer.text).toContain('an ordinary file');
});
