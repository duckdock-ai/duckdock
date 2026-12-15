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
import { READS_ITSELF, rulesChain } from '../src/agents/adapters/projectRules.js';
import { glossaryBrief } from '../src/flows/projectGuides.js';
import { previewDocuments } from '../src/knowledge/documents.js';
import { createProject } from '../src/db.js';
import '../src/projects/linked.js';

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
symlinkSync(join(outside, 'local.key'), join(copy, 'AGENTS.md'));
symlinkSync(join(outside, 'local.key'), join(copy, 'GLOSSARY.md'));
const plain = join(root, 'plain');
mkdirSync(join(plain, 'docs'), { recursive: true });
writeFileSync(join(plain, 'docs', 'guide.md'), '# Guide\n\nan ordinary page');
symlinkSync(join(outside, 'local.key'), join(plain, 'docs', 'key.md'));
const neighbour = join(root, 'neighbour');
mkdirSync(neighbour, { recursive: true });
execFileSync('git', ['init', '-q'], { cwd: neighbour });
symlinkSync(join(outside, 'local.key'), join(neighbour, 'key.txt'));
writeFileSync(join(neighbour, 'readme.txt'), 'an ordinary file');
execFileSync('git', ['add', '.'], { cwd: neighbour });
execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'one'], { cwd: neighbour });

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

test('rules and guides of the working copy are not read through a link out of it', () => {
  expect(rulesChain(copy, READS_ITSELF.nothing)).not.toContain(SECRET);
  expect(glossaryBrief(copy)).not.toContain(SECRET);
});

test('documents of a folder without git are not indexed through a link out of it', async () => {
  const project = createProject({ name: 'Plain folder', repo_path: plain, base_branch: 'main', slots: 1 });
  const { documents } = await previewDocuments(project, ['docs/**']);
  expect(documents.map((one) => one.path)).toEqual(['docs/guide.md']);
});

test('linked_read does not follow a tracked link out of the linked project', async () => {
  const ctx = { ...context(), linked: [{ id: 'n1', name: 'Neighbour', repo_path: neighbour, base_branch: 'main', note: '' }] };
  expect(await tool('linked_read').run({ project: 'Neighbour', path: 'key.txt' }, ctx)).not.toContain(SECRET);
  expect(await tool('linked_read').run({ project: 'Neighbour', path: 'readme.txt' }, ctx)).toContain('an ordinary file');
});
