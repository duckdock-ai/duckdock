import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository, startInstance, until, type Instance } from './instance.js';

const TEST_WITHIN_MS = 90_000;
const WAIT_MS = 30_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string(), sessions: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const askedShape = z.object({ system: z.array(z.object({ text: z.string() })), messages: z.array(z.object({ role: z.string(), content: z.unknown() })) });

const asked: z.infer<typeof askedShape>[] = [];
const FIRST_ANSWER = 'I looked at it once.';
const answers = [FIRST_ANSWER, 'I still remember the first answer.'];
const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
function streamed(text: string): Response {
  const body = [
    sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } }),
    sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
    sse('content_block_stop', { type: 'content_block_stop', index: 0 }),
    sse('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } }),
    sse('message_stop', { type: 'message_stop' }),
  ].join('');
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}
const model = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (req) => {
    if (new URL(req.url).pathname !== '/v1/messages') return new Response('not found', { status: 404 });
    asked.push(askedShape.parse(await req.json()));
    return streamed(answers[asked.length - 1] ?? 'done');
  },
});

let dock: Instance;
let repo: string;
let projectId: string;
let agentId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Own loop' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  agentId = (await dock.call('agent.create', { name: 'Looper', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(true); rmSync(repo, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const settled = (id: string, requests: number) => until(async () => {
  const task = await taskOf(id);
  return asked.length >= requests && task && task.status !== 'running' && task.status !== 'ready' ? task : undefined;
}, WAIT_MS, 'the agent run to end');

test('a duckdock session is kept in the database and resumes after the server restarts', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Remember', description: 'Say what you see.', agent_id: agentId, start: true }, idShape);
  const first = await settled(task.id, 1);
  const session = Object.values(z.record(z.string(), z.object({ id: z.string() })).parse(JSON.parse(first.sessions)))[0]?.id ?? '';
  expect(session).not.toBe('');
  await dock.restart();
  await dock.call('task.message', { id: task.id, text: 'And now?' }, z.unknown());
  await settled(task.id, 2);
  const again = asked[1];
  expect(again?.system[0]?.text).toBe(asked[0]?.system[0]?.text);
  expect(JSON.stringify(again?.messages)).toContain(FIRST_ANSWER);
  expect(again?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  expect(JSON.stringify(again?.messages.at(-1))).toContain('And now?');
}, TEST_WITHIN_MS);
