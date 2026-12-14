import { afterAll, beforeEach, expect, test } from 'bun:test';
import { z } from 'zod';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConnection, createProject, deleteConnection, saveMemory, setSetting } from '../src/db.js';
import '../src/knowledge/chunks.js';
import { fillEmbeddings, indexStatus } from '../src/knowledge/embeddings.js';
import { knowledgeDocuments, knowledgeVectors } from '../src/knowledge/indexCommands.js';
import { searchKnowledge } from '../src/knowledge/search.js';
import { CommandError, run } from '../src/platform/command.js';
import { embedderSettings } from '../src/settings/config.js';

setSetting('knowledge_terms_model', '');

const DIMENSIONS = 8;
const REFUSED_WORD = 'unembeddable';
const MODEL = 'tiny-embed';
const asked: string[][] = [];
const service = { down: false };
const Body = z.object({ model: z.string(), input: z.array(z.string()) });
const vectorOf = (text: string) => Array.from({ length: DIMENSIONS }, (_, i) => [...text.toLowerCase()].filter((ch) => ch.charCodeAt(0) % DIMENSIONS === i).length + 1);
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    if (service.down) return new Response('down', { status: 503 });
    const body = Body.parse(await request.json());
    if (body.model !== MODEL) return Response.json({ error: { message: 'model not found' } }, { status: 404 });
    asked.push(body.input);
    if (body.input.some((text) => text.includes(REFUSED_WORD))) return Response.json({ error: { message: 'input too long' } }, { status: 400 });
    return Response.json({ object: 'list', model: MODEL, data: body.input.map((text, index) => ({ object: 'embedding', index, embedding: vectorOf(text) })) });
  },
});
afterAll(() => { deleteConnection(local.id); void server.stop(true); });

const local = createConnection({ name: 'Local vectors', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: `http://127.0.0.1:${server.port}/v1`, models: MODEL });
const operator = { kind: 'operator' as const };
const projectNamed = (name: string) => createProject({ name, repo_path: '', base_branch: 'main', slots: 1 });
const page = (project: { id: string }, title: string, body: string) => saveMemory({ project_id: project.id, kind: 'note', title, body, author: 'operator', origin: 'person' });
beforeEach(() => { asked.length = 0; service.down = false; });

test('search by meaning is turned on only after the model answers a real request', async () => {
  const refused = await run(knowledgeVectors, { connection_id: local.id, model: 'no-such-model' }, operator).catch((e: unknown) => e);
  expect(refused).toBeInstanceOf(CommandError);
  expect(embedderSettings().model).toBe('');
  await run(knowledgeVectors, { connection_id: local.id, model: MODEL }, operator);
  expect(embedderSettings()).toEqual({ connectionId: local.id, model: MODEL });
});

test('the chunks of the knowledge go to the service together, not one request per chunk', async () => {
  await run(knowledgeVectors, { connection_id: '' }, operator);
  const project = projectNamed('Batches');
  for (const n of [1, 2, 3, 4, 5]) page(project, `Release step ${n}`, `Step ${n} of the release is described here.`);
  await run(knowledgeVectors, { connection_id: local.id, model: MODEL }, operator);
  await fillEmbeddings();
  const batches = asked.filter((inputs) => inputs.some((text) => text.includes('Release step')));
  expect(batches.length).toBe(1);
  expect(batches[0]?.filter((text) => text.includes('Release step')).length).toBe(indexStatus(project.id).chunks);
});

test('a chunk the service refuses is marked and the others still get their vectors', async () => {
  await run(knowledgeVectors, { connection_id: local.id, model: MODEL }, operator);
  const project = projectNamed('Refused');
  page(project, 'Huge export', `This export is ${REFUSED_WORD}.`);
  page(project, 'Small export', 'This export is fine.');
  await fillEmbeddings();
  const status = indexStatus(project.id);
  expect(status.refused).toBe(1);
  expect(status.embedded).toBe(status.chunks - 1);
});

test('when the service is down nothing is marked refused and the search says it fell back to words', async () => {
  await run(knowledgeVectors, { connection_id: local.id, model: MODEL }, operator);
  service.down = true;
  const project = projectNamed('Down');
  page(project, 'Deploy checklist', 'Run the migrations before the deploy.');
  await fillEmbeddings();
  const status = indexStatus(project.id);
  expect(status.error).not.toBe('');
  expect(status.refused).toBe(0);
  const { note } = await searchKnowledge(project.id, 'deploy');
  expect(note).not.toBe('');
});

test('a text whose vector was computed before is not sent again', async () => {
  await run(knowledgeVectors, { connection_id: local.id, model: MODEL }, operator);
  const project = projectNamed('Cache');
  const first = page(project, 'Backup policy', 'Backups are kept for thirty days.');
  await fillEmbeddings();
  saveMemory({ id: first.id, project_id: project.id, kind: 'note', title: 'Backup policy', body: 'Backups are kept for ninety days.', author: 'operator', origin: 'person' });
  await fillEmbeddings();
  asked.length = 0;
  saveMemory({ id: first.id, project_id: project.id, kind: 'note', title: 'Backup policy', body: 'Backups are kept for thirty days.', author: 'operator', origin: 'person' });
  await fillEmbeddings();
  expect(asked).toEqual([]);
});

const WAIT_FOR_VECTORS_MS = 5000;
const POLL_MS = 20;
test('documents turned on after search by meaning get their vectors without anything else happening', async () => {
  await run(knowledgeVectors, { connection_id: local.id, model: MODEL }, operator);
  const repo = mkdtempSync(join(tmpdir(), 'duckdock-vector-docs-'));
  writeFileSync(join(repo, 'README.md'), '# Tea shop\nGreen tea ships within two days.');
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=t', '-c', 'user.email=t@localhost', 'commit', '-q', '-m', 'start']]) Bun.spawnSync(['git', ...args], { cwd: repo });
  const project = createProject({ name: 'Documents with vectors', repo_path: repo, base_branch: 'main', slots: 1 });
  await run(knowledgeDocuments, { project_id: project.id, globs: ['README*'] }, operator);
  const until = Date.now() + WAIT_FOR_VECTORS_MS;
  while (Date.now() < until && indexStatus(project.id).embedded < indexStatus(project.id).chunks) await Bun.sleep(POLL_MS);
  expect(indexStatus(project.id).chunks).toBeGreaterThan(0);
  expect(indexStatus(project.id).embedded).toBe(indexStatus(project.id).chunks);
});
