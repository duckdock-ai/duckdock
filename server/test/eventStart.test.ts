import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const firedShape = z.object({ task_id: z.string().nullable(), started: z.number(), problem: z.string() });
const stateShape = z.object({ tasks: z.array(z.object({ id: z.string(), title: z.string(), description: z.string() })), triggers: z.array(z.object({ id: z.string(), problem: z.string(), watching: z.boolean() })) });

const cards: { id: number; title: string; author: { name: string } }[] = [{ id: 1, title: 'Old card', author: { name: 'hen' } }];
let refuse = false;
const board = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (request) => {
    const url = new URL(request.url);
    if (refuse) return new Response('{"error":"down"}', { status: 503 });
    if (url.pathname === '/me') return Response.json({ ok: true });
    if (url.pathname === '/boards/main/cards') return Response.json({ cards: [...cards].reverse() });
    return new Response('{}', { status: 404 });
  },
});

const plugin = (address: string) => `export default {
  id: 'board',
  register(api) {
    api.service({ id: 'board.cards', name: 'Card board', popular: false, site: '', fields: [{ key: 'token', secret: true }], auth: { kind: 'headers', headers: { authorization: 'Bearer {token}' } }, test: { method: 'GET', url: '${address}/me' },
      events: [{ id: 'card', name: { en: 'New card' }, path: '/boards/{board}/cards', items: 'cards', key: 'id', fields: [{ id: 'board', required: true, words: { en: { label: 'Board' } } }], outputs: [{ path: 'title', words: { en: 'Title' } }] }] });
  },
};
`;

let dock: Instance;
let repo: string;
let projectId: string;
let triggerId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Events' }, idShape)).id;
  const folder = join(dock.home, 'plugins', 'board');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'plugin.json'), JSON.stringify({ id: 'board', name: 'Board', api: 1, entry: 'index.js' }));
  writeFileSync(join(folder, 'index.js'), plugin(`http://127.0.0.1:${board.port}`));
  await dock.call('plugin.enable', { id: 'board' }, z.object({ state: z.literal('on') }));
  await dock.call('service.connect', { service: 'board.cards', name: 'Our board', values: { token: 'made-up' }, for: 'shared' }, z.object({ ok: z.literal(true) }));
});

afterAll(async () => {
  await dock.stop();
  await board.stop(true);
  rmSync(repo, { recursive: true, force: true });
});

test('a start by an event is refused without its field, and its first check starts nothing', async () => {
  const asked = { project_id: projectId, name: 'New cards', connection: 'Our board', event: 'card', title: 'Card {{event.id}}: {{event.title}}', description: 'From {{event.author.name}}' };
  await expect(dock.call('trigger.save', { ...asked, inputs: {} }, idShape)).rejects.toThrow('board');
  await expect(dock.call('trigger.save', { ...asked, event: 'nothing', inputs: { board: 'main' } }, idShape)).rejects.toThrow();
  triggerId = (await dock.call('trigger.save', { ...asked, inputs: { board: 'main' } }, idShape)).id;
  expect(await dock.call('trigger.fire', { id: triggerId }, firedShape)).toMatchObject({ started: 0, problem: '' });
  const state = await dock.get('/api/state', stateShape);
  expect(state.triggers.find((one) => one.id === triggerId)?.watching).toBe(true);
  expect(state.tasks).toEqual([]);
}, TEST_WITHIN_MS);

test('every new thing starts one task, filled in from what happened, and only once', async () => {
  cards.push({ id: 2, title: 'Fix the gate', author: { name: 'duck' } }, { id: 3, title: 'Paint the pond', author: { name: 'goose' } });
  expect((await dock.call('trigger.fire', { id: triggerId }, firedShape)).started).toBe(2);
  const tasks = (await dock.get('/api/state', stateShape)).tasks;
  expect(tasks.map((one) => one.title).sort()).toEqual(['Card 2: Fix the gate', 'Card 3: Paint the pond']);
  expect(tasks.find((one) => one.title.startsWith('Card 2'))?.description).toBe('From duck');
  expect((await dock.call('trigger.fire', { id: triggerId }, firedShape)).started).toBe(0);
}, TEST_WITHIN_MS);

test('a service that does not answer leaves the reason on the start and nothing is lost', async () => {
  refuse = true;
  cards.push({ id: 4, title: 'Feed the ducks', author: { name: 'duck' } });
  const failed = await dock.call('trigger.fire', { id: triggerId }, firedShape);
  expect(failed.started).toBe(0);
  expect(failed.problem).toContain('503');
  refuse = false;
  expect(await dock.call('trigger.fire', { id: triggerId }, firedShape)).toMatchObject({ started: 1, problem: '' });
}, TEST_WITHIN_MS);
