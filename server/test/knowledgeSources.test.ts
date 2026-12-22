import { signedBy } from '../src/people/people.ee.js';
import { expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { addChat, addDecision, createConversation, createProject, createTask, setSetting, setTask } from '../src/db.js';
import '../src/knowledge/chunks.js';
import { memoryTools, type ToolContext } from '../src/knowledge/memory.js';
import { knowledgeDocuments, knowledgeDocumentsList } from '../src/knowledge/indexCommands.js';
import { refreshDocuments } from '../src/knowledge/documents.js';
import { earlierHint, indexHistoryNow } from '../src/knowledge/history.js';
import { registerDocumentParser } from '../src/knowledge/documentParsers.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { run } from '../src/platform/command.js';
import { announce } from '../src/platform/lifecycle.js';

setSetting('service_terms_model', '');

const FIXTURES = join(import.meta.dir, 'kit', 'fixtures', 'knowledge');
const operator = { kind: 'operator' as const };
const git = (cwd: string, ...args: string[]) => { const ran = Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { cwd }); if (ran.exitCode !== 0) throw new Error(ran.stderr.toString()); };
function repoWith(files: Record<string, string>): string {
  const repo = mkdtempSync(join(tmpdir(), 'duckdock-docs-'));
  git(repo, 'init', '-q', '-b', 'main');
  for (const [path, from] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    if (from.startsWith('fixture:')) copyFileSync(join(FIXTURES, from.slice('fixture:'.length)), join(repo, path)); else writeFileSync(join(repo, path), from);
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'start');
  return repo;
}
const contextOf = (projectId: string): ToolContext => ({ projectId, taskId: null, author: 'tester', readOnly: true, role: 'work', outcome: emptyOutcome() });
const tool = (name: string) => { const found = memoryTools.find((t) => t.name === name); if (!found) throw new Error(name); return found; };
const search = (projectId: string, query: string, source?: string) => tool('memory_search').run({ query, ...(source ? { source } : {}) }, contextOf(projectId));

const SPEC_FILES = {
  'README.md': '# Shop\nThe shop sells tea.',
  'AGENTS.md': '# Rules\nNever deploy on Friday.',
  'docs/settlement.pdf': 'fixture:settlement.pdf',
  'docs/scanned.pdf': 'fixture:scanned.pdf',
  'docs/orders.docx': 'fixture:orders.docx',
  'src/app.ts': 'export const app = 1;',
};
async function documentsProject(name: string) {
  const project = createProject({ name, repo_path: repoWith(SPEC_FILES), base_branch: 'main', slots: 1 });
  await run(knowledgeDocuments, { project_id: project.id, globs: ['README*', 'docs/**'] }, operator);
  return project;
}

test('a scanned PDF is listed as not indexed with its reason, and the rule files are not taken', async () => {
  const project = await documentsProject('Scans');
  const { documents } = run(knowledgeDocumentsList, { project_id: project.id }, operator);
  const byPath = new Map(documents.map((d) => [d.path, d]));
  expect(byPath.get('docs/scanned.pdf')).toMatchObject({ state: 'skipped', reason: 'no_text' });
  expect(byPath.get('docs/settlement.pdf')).toMatchObject({ state: 'indexed', pages: 3 });
  expect(byPath.has('AGENTS.md')).toBe(false);
  expect(byPath.has('src/app.ts')).toBe(false);
});

test('a finding in a PDF names the file and the page, and memory_read opens that page', async () => {
  const project = await documentsProject('Spec');
  const answer = await search(project.id, 'chargeback answered within seven days');
  expect(answer).toContain('[docs/settlement.pdf] document: docs/settlement.pdf (note');
  expect(answer).toContain('section p3: page 3');
  const page = await tool('memory_read').run({ id: 'docs/settlement.pdf', section: 'p3' }, contextOf(project.id));
  expect(page).toContain('delivery proof');
});

test('a Word document is searched by its text', async () => {
  const project = await documentsProject('Word');
  const answer = await search(project.id, 'partial refund keeps the order open', 'documents');
  expect(answer).toContain('[docs/orders.docx]');
});

test('a change on the main branch is found after the next refresh, and a removed file is forgotten', async () => {
  const project = await documentsProject('Fresh');
  writeFileSync(join(project.repo_path, 'docs/deploy.md'), '## Deploy\nReleases go out every second Tuesday.');
  rmSync(join(project.repo_path, 'README.md'));
  git(project.repo_path, 'add', '-A');
  git(project.repo_path, 'commit', '-q', '-m', 'change');
  await refreshDocuments(project.id);
  expect(await search(project.id, 'second Tuesday releases')).toContain('[docs/deploy.md]');
  expect(await search(project.id, 'shop sells tea')).not.toContain('[README.md]');
});

test('a format a plugin reads is indexed like the built-in ones', async () => {
  const forget = registerDocumentParser({ id: 'test.org', name: 'Org notes', extensions: ['.org'], mimeTypes: ['text/org'], parse: async (bytes) => ({ kind: 'markdown', text: new TextDecoder().decode(bytes).replaceAll('*', '#') }) });
  try {
    const project = createProject({ name: 'Plugin format', repo_path: repoWith({ 'docs/prices.org': '* Prices\ngreen tea costs 12 EUR\nblack tea costs 9 EUR' }), base_branch: 'main', slots: 1 });
    await run(knowledgeDocuments, { project_id: project.id, globs: ['docs/**'] }, operator);
    expect(await search(project.id, 'green tea price')).toContain('[docs/prices.org]');
  } finally { forget(); }
});

test('a finished task is found by why it was decided, marked as history and named by its id', async () => {
  const project = createProject({ name: 'Past tasks', repo_path: '', base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Remove the XML export', description: 'The XML export breaks on every schema change.' });
  addDecision({ project_id: project.id, task_id: task.id, task_title: task.title, kind: 'accepted', decider_kind: 'person', decider: 'anna', rule_id: null, why: 'Nobody called the XML endpoint for six months.', evidence: '[]', gate: '{}', page_id: null, would: '[]' });
  setTask(task.id, { status: 'done' });
  announce('taskMoved', { taskId: task.id, from: 'review', to: 'done', by: 'anna' });
  const answer = await search(project.id, 'why was the XML endpoint dropped');
  expect(answer).toContain(`[task:${task.id}] task: Remove the XML export (history`);
});

test('a task that is still being worked on is not history yet', async () => {
  const project = createProject({ name: 'Running tasks', repo_path: '', base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Rotate the signing keys', description: 'Rotate the signing keys every quarter.' });
  indexHistoryNow();
  expect(await search(project.id, 'rotate signing keys')).not.toContain(`[task:${task.id}]`);
});

test('a new conversation with the lead points to an earlier one on the same subject, and not to an unrelated one', async () => {
  const project = createProject({ name: 'Conversations', repo_path: '', base_branch: 'main', slots: 1 });
  const earlier = createConversation(project.id, signedBy());
  addChat(project.id, 'user', 'How should notifications reach the browser?', { conversationId: earlier.id });
  addChat(project.id, 'agent', 'Use server-sent events: one direction, and they pass the proxies.', { conversationId: earlier.id });
  announce('leadAnswered', { conversationId: earlier.id });
  const now = createConversation(project.id, signedBy());
  expect(await earlierHint(project.id, 'design how notifications reach the browser', now.id)).toContain(`[conversation:${earlier.id}]`);
  expect(await earlierHint(project.id, 'design how notifications reach the browser', earlier.id)).toBe('');
});
