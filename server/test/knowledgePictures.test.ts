import { afterAll, expect, test } from 'bun:test';
import { fakeServersArePaid } from './kit/server.js';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { eq } from 'drizzle-orm';
import { createConnection, createProject, deleteConnection, forgetSettingsStartingWith, RUN_KIND, setConnection, setSetting } from '../src/db.js';
import { orm } from '../src/db/connection.js';
import { runs } from '../src/db/schema/index.js';
import { memoryTools, type ToolContext } from '../src/knowledge/memory.js';
import { knowledgeDocumentRead, knowledgeDocuments, knowledgeDocumentsList } from '../src/knowledge/indexCommands.js';
import { refreshDocuments } from '../src/knowledge/documents.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { run } from '../src/platform/command.js';
import { serviceKeys } from '../src/settings/serviceRoles.shared.js';
import { scriptedModel } from './kit/model.js';
import { pngOf } from '../src/knowledge/png.js';

setSetting('service_terms_model', '');
const READING = 'A sign-in form with a red error under the password.\nText in the picture:\nWrong password, try again';
const model = scriptedModel([{ text: READING }]);
const connection = createConnection({ name: 'Sees pictures', runtime: 'duckdock', auth: 'endpoint', base_url: model.url, models: 'm' });
setConnection(connection.id, { ok: 1, checked: Date.now() });
const pricedAgain = fakeServersArePaid();
afterAll(() => { pricedAgain(); model.stop(); deleteConnection(connection.id); forgetSettingsStartingWith('service_pictures'); forgetSettingsStartingWith('knowledge_pictures'); });

const FIXTURES = join(import.meta.dir, 'kit', 'fixtures', 'knowledge');
const operator = { kind: 'operator' as const };
const git = (cwd: string, ...args: string[]) => { const ran = Bun.spawnSync(['git', '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { cwd }); if (ran.exitCode !== 0) throw new Error(ran.stderr.toString()); };
function repoWith(files: Record<string, string>): string {
  const repo = mkdtempSync(join(tmpdir(), 'duckdock-pictures-'));
  git(repo, 'init', '-q', '-b', 'main');
  for (const [path, fixture] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    copyFileSync(join(FIXTURES, fixture), join(repo, path));
  }
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'start');
  return repo;
}
const contextOf = (projectId: string): ToolContext => ({ projectId, taskId: null, author: 'tester', readOnly: true, role: 'work', outcome: emptyOutcome() });
const tool = (name: string) => { const found = memoryTools.find((t) => t.name === name); if (!found) throw new Error(name); return found; };
const listed = (projectId: string, path: string) => run(knowledgeDocumentsList, { project_id: projectId }, operator).documents.find((d) => d.path === path);
const pictureRuns = () => orm.select().from(runs).where(eq(runs.connection_id, connection.id)).all().filter((row) => row.kind === RUN_KIND.pictures);
const chooseReader = () => { setSetting(serviceKeys('pictures').model, 'm'); setSetting(serviceKeys('pictures').connection, connection.id); };

test('with no pictures model a screenshot is left out and says why, and nothing is sent', async () => {
  const project = createProject({ name: 'No reader', repo_path: repoWith({ 'docs/login.png': 'screenshot.png' }), base_branch: 'main', slots: 1 });
  await run(knowledgeDocuments, { project_id: project.id, globs: ['docs/**'] }, operator);
  expect(listed(project.id, 'docs/login.png')).toMatchObject({ state: 'skipped', reason: 'no_text', report: { skipped: [{ why: 'off' }] } });
  expect(model.requests).toHaveLength(0);
});

test('a screenshot is read once by the pictures model, searched by its text, and an agent gets the picture itself', async () => {
  chooseReader();
  const project = createProject({ name: 'Reader', repo_path: repoWith({ 'docs/login.png': 'screenshot.png' }), base_branch: 'main', slots: 1 });
  await run(knowledgeDocuments, { project_id: project.id, globs: ['docs/**'] }, operator);
  expect(listed(project.id, 'docs/login.png')).toMatchObject({ state: 'indexed', report: { recognized: [{ read: 'picture', chars: READING.length }] } });
  expect(JSON.stringify(model.requests[0]?.body)).toContain('data:image/png;base64,');
  expect(pictureRuns().map((row) => row.project_id)).toEqual([project.id]);
  expect(await tool('memory_search').run({ query: 'wrong password' }, contextOf(project.id))).toContain('[docs/login.png]');
  const reply = await tool('memory_read').run({ id: 'docs/login.png' }, contextOf(project.id));
  expect(typeof reply === 'string' ? [] : reply.pictures.map((p) => p.type)).toEqual(['image/png']);
  const again = createProject({ name: 'Same picture', repo_path: repoWith({ 'shots/login.png': 'screenshot.png' }), base_branch: 'main', slots: 1 });
  await run(knowledgeDocuments, { project_id: again.id, globs: ['shots/**'] }, operator);
  expect(listed(again.id, 'shots/login.png')?.state).toBe('indexed');
  expect(model.requests).toHaveLength(1);
});

test('a scan with more pages than the cap waits with its price until a person allows it', async () => {
  chooseReader();
  setSetting('knowledge_pictures_cap', '0');
  const project = createProject({ name: 'Capped', repo_path: repoWith({ 'docs/invoice.pdf': 'scanned.pdf' }), base_branch: 'main', slots: 1 });
  await run(knowledgeDocuments, { project_id: project.id, globs: ['docs/**'] }, operator);
  const waiting = listed(project.id, 'docs/invoice.pdf');
  expect(waiting).toMatchObject({ state: 'skipped', report: { waiting: { pictures: 1 }, skipped: [{ where: { at: 'page', n: 1 }, why: 'waiting' }] } });
  expect(waiting?.report.waiting?.dollars).toBeGreaterThan(0);
  const sent = model.requests.length;
  await run(knowledgeDocumentRead, { project_id: project.id, path: 'docs/invoice.pdf' }, operator);
  await refreshDocuments(project.id);
  expect(model.requests).toHaveLength(sent + 1);
  expect(listed(project.id, 'docs/invoice.pdf')).toMatchObject({ state: 'indexed', pages: 1, report: { waiting: null, recognized: [{ read: 'scan', where: { at: 'page', n: 1 } }] } });
});

const freshPicture = () => pngOf({ width: 80, height: 80, channels: 3, data: crypto.getRandomValues(new Uint8Array(80 * 80 * 3)) });
test('a document allowed while another one is being read is read too, though the reading has passed it', async () => {
  chooseReader();
  setSetting('knowledge_pictures_cap', '0');
  const repo = repoWith({});
  writeFileSync(join(repo, 'first.png'), freshPicture());
  writeFileSync(join(repo, 'second.png'), freshPicture());
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'pictures');
  const project = createProject({ name: 'Two at once', repo_path: repo, base_branch: 'main', slots: 1 });
  await run(knowledgeDocuments, { project_id: project.id, globs: ['*.png'] }, operator);
  expect([listed(project.id, 'first.png')?.report.waiting?.pictures, listed(project.id, 'second.png')?.report.waiting?.pictures]).toEqual([1, 1]);
  const sent = model.requests.length;
  await run(knowledgeDocumentRead, { project_id: project.id, path: 'second.png' }, operator);
  await model.arrived(sent + 1);
  await run(knowledgeDocumentRead, { project_id: project.id, path: 'first.png' }, operator);
  await refreshDocuments(project.id);
  expect([listed(project.id, 'first.png')?.state, listed(project.id, 'second.png')?.state]).toEqual(['indexed', 'indexed']);
});
