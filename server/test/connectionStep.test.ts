import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape), pipelines: z.array(z.object({ id: z.string(), stages: z.array(z.object({ settings: z.record(z.string(), z.string()).optional() })) })) });

const asked: string[] = [];
const desk = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (request) => {
    const url = new URL(request.url);
    asked.push(url.pathname);
    return url.pathname === '/me' || url.pathname === '/ping' ? Response.json({ ok: true }) : new Response('{}', { status: 404 });
  },
});
const plugin = `export default {
  id: 'desk',
  register(api) {
    api.service({ id: 'desk.api', name: 'Desk', popular: false, site: '', fields: [{ key: 'token', secret: true }], auth: { kind: 'headers', headers: { authorization: 'Bearer {token}' } }, test: { method: 'GET', url: 'http://127.0.0.1:${desk.port}/me' },
      actions: [{ id: 'message', name: { en: 'Post a message' }, method: 'POST', path: '/messages', body: '{"channel":"{channel}","text":"{text}"}', fields: [{ id: 'channel', required: true, words: { en: { label: 'Channel' } } }, { id: 'text', required: true, words: { en: { label: 'Text' } } }] }] });
  },
};
`;

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Connections' }, idShape)).id;
  const folder = join(dock.home, 'plugins', 'desk');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ id: 'desk', name: 'Desk', api: 1, entry: 'index.js' }));
  writeFileSync(join(folder, 'index.js'), plugin);
  await dock.call('plugin.enable', { id: 'desk' }, z.object({ state: z.literal('on') }));
});

afterAll(async () => {
  await dock.stop();
  await desk.stop(true);
  rmSync(repo, { recursive: true, force: true });
});

test('a step that holds a connection by its id keeps working after the connection is renamed', async () => {
  const connection = await dock.call('service.connect', { service: 'desk.api', name: 'Front desk', values: { token: 'made-up' }, for: 'shared' }, idShape);
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Ping the desk', purpose: 'One request.', steps: [{ name: 'Ping', type: 'request', settings: { connection: connection.id, connection_name: 'Front desk', method: 'GET', path: '/ping' } }] }, idShape);
  await dock.call('service.update', { id: connection.id, name: 'Back desk' }, z.unknown());
  const task = await dock.call('task.create', { project_id: projectId, title: 'Ping it', pipeline: pipeline.id, start: true }, taskShape);
  await until(async () => ((await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the task to finish');
  expect(asked).toContain('/ping');
}, TEST_WITHIN_MS);

test('a pipeline does not go live while a step has no connection or one that is gone', async () => {
  const save = (connection: Record<string, string>) => dock.call('pipeline.save', { project_id: projectId, name: `Check ${Object.values(connection).join(' ') || 'none'}`, purpose: 'Checked.', steps: [{ name: 'Ping', type: 'request', settings: { ...connection, method: 'GET', path: '/ping' } }] }, z.unknown()).catch((e: unknown) => String(e));
  expect(String(await save({}))).toContain('connection');
  expect(String(await save({ connection: 'gone-id', connection_name: 'Old desk' }))).toContain('Old desk');
});

test('a step keeps the fields of its action, and when its connection is deleted later the task waits for a person', async () => {
  const connection = await dock.call('service.connect', { service: 'desk.api', name: 'Side desk', values: { token: 'made-up' }, for: 'shared' }, idShape);
  const fields = { connection: connection.id, connection_name: 'Side desk', action: 'message', in_channel: 'C01', in_text: 'Done: {{task.title}}', stray: 'dropped' };
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Tell the desk', purpose: 'A message goes to the desk.', steps: [{ name: 'Tell', type: 'service', settings: fields }] }, idShape);
  const kept = (await dock.get('/api/state', stateShape)).pipelines.find((p) => p.id === pipeline.id)?.stages[0]?.settings;
  expect(kept).toEqual({ connection: connection.id, connection_name: 'Side desk', action: 'message', in_channel: 'C01', in_text: 'Done: {{task.title}}' });
  await dock.call('service.delete', { id: connection.id }, z.unknown());
  const task = await dock.call('task.create', { project_id: projectId, title: 'After the desk left', pipeline: pipeline.id, start: true }, taskShape);
  const held = await until(async () => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === task.id && t.status !== 'ready' && t.status !== 'running'), STEP_WITHIN_MS, 'the task to stop at the step');
  expect(held.status).toBe('review');
}, TEST_WITHIN_MS);
