import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';
import { scratch } from './kit/temp.js';
import { fakeServer } from './kit/server.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string(), activity: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const askedShape = z.object({ messages: z.array(z.object({ role: z.string(), content: z.unknown() })) });
type Message = z.infer<typeof askedShape>['messages'][number];

const FIX = 'Make the check pass';
const STOP = 'Stop the slow check';
const FIXED = 'fixed.txt';
const ALSO = 'Also keep the readme as it is.';
const marks = scratch('engine');
const PID_FILE = join(marks, 'check.pid');
const CHECK_STARTED = join(marks, 'check.started');

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const opening = () => sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
const closing = (reason: string) => [sse('message_delta', { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }), sse('message_stop', { type: 'message_stop' })].join('');
const streamOf = (body: string) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
const said = (text: string) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('end_turn')].join(''));
const calls = (name: string, input: object) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `call-${name}-${Date.now()}`, name, input: {} } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('tool_use')].join(''));

const text = (message: Message | undefined) => JSON.stringify(message?.content ?? '');
const reworkAsks: string[] = [];
function nextOf(messages: Message[]): Response {
  const last = messages.at(-1);
  const result = text(last).includes('tool_result');
  if (!result && text(last).includes(FIXED) && messages.length > 1) { reworkAsks.push(text(last)); return calls('Write', { file_path: FIXED, content: 'ok\n' }); }
  if (!result) return calls('Write', { file_path: 'greeting.txt', content: 'hello\n' });
  if (text(last).includes('report_result')) return said('Done.');
  return calls('report_result', { summary: 'Wrote the file.' });
}
const model = fakeServer(async (req) => {
    if (new URL(req.url).pathname !== '/v1/messages') return new Response('not found', { status: 404 });
    return nextOf(askedShape.parse(await req.json()).messages);
  }
);

let dock: App;
let repo: string;
let slowRepo: string;
let projectId: string;
let slowProjectId: string;
let coder: string;

beforeAll(async () => {
  dock = await startApp();
  repo = repository({ 'README.md': 'x\n' });
  slowRepo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Rework' }, idShape)).id;
  slowProjectId = (await dock.call('project.create', { repo_path: slowRepo, name: 'Slow check' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off', check_command: `sleep 2 && test -f ${FIXED}` }, z.unknown());
  await dock.call('project.update', { id: slowProjectId, isolation: 'off', check_command: `echo $$ > ${PID_FILE} && touch ${CHECK_STARTED} && sleep 60` }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  coder = (await dock.call('agent.create', { name: 'Fake coder', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(); for (const dir of [repo, slowRepo, marks]) rmSync(dir, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('a single agent without a pipeline gets the work back when the check fails, with the message a person sent meanwhile', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: FIX, description: 'Add a greeting.', agent_id: coder, start: true }, idShape);
  await until(async () => ((await taskOf(task.id))?.activity.includes(FIXED) ? true : undefined), WAIT_MS, 'the check to run');
  await dock.call('task.message', { id: task.id, text: ALSO }, z.unknown());
  const waits = await until(async () => { const now = await taskOf(task.id); return now?.status === 'review' || now?.status === 'blocked' ? now : undefined; }, WAIT_MS, 'the task to wait for a person');
  expect(waits.status).toBe('review');
  expect(reworkAsks).toHaveLength(1);
  expect(reworkAsks[0]).toContain(ALSO);
}, TEST_WITHIN_MS);

test('stopping a task during its check stops the check command at once and the task is stopped, not moved on', async () => {
  const task = await dock.call('task.create', { project_id: slowProjectId, title: STOP, description: 'Add a greeting.', agent_id: coder, start: true }, idShape);
  await until(async () => (existsSync(CHECK_STARTED) ? true : undefined), WAIT_MS, 'the check to start');
  const pid = Number(readFileSync(PID_FILE, 'utf8').trim());
  expect(alive(pid)).toBe(true);
  expect(await dock.call('task.stop', { id: task.id }, z.object({ stopped: z.boolean() }))).toEqual({ stopped: true });
  await until(async () => (alive(pid) ? undefined : true), WAIT_MS, 'the check command to end');
  expect((await taskOf(task.id))?.status).toBe('blocked');
  rmSync(CHECK_STARTED);
  await dock.call('task.update', { id: task.id, status: 'ready' }, z.unknown());
  await until(async () => ((await taskOf(task.id))?.status === 'running' ? true : undefined), WAIT_MS, 'the task to run again');
  await until(async () => (existsSync(CHECK_STARTED) ? true : undefined), WAIT_MS, 'the check to start again');
  const again = Number(readFileSync(PID_FILE, 'utf8').trim());
  await dock.call('task.stop', { id: task.id }, z.unknown());
  await until(async () => (alive(again) ? undefined : true), WAIT_MS, 'the second check command to end');
}, TEST_WITHIN_MS);
