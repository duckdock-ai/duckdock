import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';
import { MIN_WINDOW_TOKENS } from '../src/agents/adapters/duckdock/compaction.js';
import { m } from '../src/platform/i18n.js';
import { scratch } from './kit/temp.js';
import { fakeServer } from './kit/server.js';

const TEST_WITHIN_MS = 30_000;
const WAIT_MS = 20_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string(), sessions: z.string(), pending_input: z.string(), steers: z.boolean() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const blockShape = z.looseObject({ type: z.string(), id: z.string().optional(), tool_use_id: z.string().optional() });
const askedShape = z.object({ model: z.string(), system: z.array(z.object({ text: z.string() })), messages: z.array(z.object({ role: z.string(), content: z.union([z.string(), z.array(blockShape)]) })) });
type Asked = z.infer<typeof askedShape>;

const asked: Asked[] = [];
const toolAsked: Asked[] = [];
const refused: string[] = [];
const TOOL_MODEL = 'tooly';
const marks = scratch('mark');
const MARK = join(marks, 'running');
const SLOW_COMMAND = `touch ${MARK} && sleep 30`;
const STEER_MODEL = 'steered';
const SMALL_MODEL = 'tiny';
const SMALL_WINDOW = 4096;
const steerAsked: Asked[] = [];
const WORKING = join(marks, 'working');
const GO = join(marks, 'go');
const WAITING_COMMAND = `touch ${WORKING} && while [ ! -f ${GO} ]; do sleep 0.1; done`;
const CORRECTION = 'Use the second file instead.';
const CUT_MODEL = 'steercut';
const cutAsked: Asked[] = [];
const CUT_WORKING = join(marks, 'working-cut');
const CUT_COMMAND = `touch ${CUT_WORKING} && sleep 30`;
const FIRST_ANSWER = 'I looked at it once.';
const answers = [FIRST_ANSWER, 'I still remember the first answer.'];
const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const opening = sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
const closing = (stop: string) => [
  sse('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }),
  sse('message_stop', { type: 'message_stop' }),
];
const events = (parts: string[]) => new Response(parts.join(''), { headers: { 'content-type': 'text/event-stream' } });
function streamed(text: string): Response {
  return events([
    opening,
    sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }),
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }),
    sse('content_block_stop', { type: 'content_block_stop', index: 0 }),
    ...closing('end_turn'),
  ]);
}
function toolUse(command: string): Response {
  return events([
    opening,
    sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'toolu_slow', name: 'Bash', input: {} } }),
    sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify({ command }) } }),
    sse('content_block_stop', { type: 'content_block_stop', index: 0 }),
    ...closing('tool_use'),
  ]);
}
const idsOf = (content: Asked['messages'][number]['content'], type: string) => (typeof content === 'string' ? [] : content.flatMap((b) => (b.type === type ? [b.id ?? b.tool_use_id ?? ''] : [])));
function unpaired(body: Asked): string | null {
  for (const [at, message] of body.messages.entries()) {
    const answeredIds = idsOf(body.messages[at + 1]?.content ?? [], 'tool_result');
    const missing = idsOf(message.content, 'tool_use').filter((id) => !answeredIds.includes(id));
    if (missing.length) return `tool_use ids were found without tool_result blocks immediately after: ${missing.join(', ')}`;
  }
  return null;
}
const BAD_REQUEST = 400;
function answer(body: Asked): Response {
  const seen = body.model === TOOL_MODEL ? toolAsked : body.model === STEER_MODEL ? steerAsked : body.model === CUT_MODEL ? cutAsked : asked;
  seen.push(body);
  const broken = unpaired(body);
  if (broken) {
    refused.push(broken);
    return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: broken } }, { status: BAD_REQUEST });
  }
  if (body.model === CUT_MODEL) return cutAsked.length === 1 ? toolUse(CUT_COMMAND) : streamed('Switched after the restart.');
  if (body.model === STEER_MODEL) return steerAsked.length === 1 ? toolUse(WAITING_COMMAND) : streamed('Switched to the second file.');
  if (body.model !== TOOL_MODEL) return streamed(answers[asked.length - 1] ?? 'done');
  return toolAsked.length === 1 ? toolUse(SLOW_COMMAND) : streamed('I checked what the command left behind.');
}
const model = fakeServer(async (req) => {
    const path = new URL(req.url).pathname;
    if (path === '/v1/messages') return answer(askedShape.parse(await req.json()));
    if (path === '/api/show') return z.object({ model: z.string() }).parse(await req.json()).model === SMALL_MODEL ? Response.json({ parameters: `num_ctx ${SMALL_WINDOW}`, model_info: { 'qwen3.context_length': MIN_WINDOW_TOKENS * 2 } }) : new Response('not found', { status: 404 });
    if (path === '/api/ps') return Response.json({ models: [] });
    return new Response('not found', { status: 404 });
  }
);

let dock: Instance;
let repo: string;
let projectId: string;
let agentId: string;
let toolAgentId: string;
let steerAgentId: string;
let smallAgentId: string;
let cutAgentId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Own loop' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake,tooly,steered,tiny,steercut' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  agentId = (await dock.call('agent.create', { name: 'Looper', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
  toolAgentId = (await dock.call('agent.create', { name: 'Runner', runtime: 'duckdock', connection_id: connection, model: TOOL_MODEL }, idShape)).id;
  steerAgentId = (await dock.call('agent.create', { name: 'Listener', runtime: 'duckdock', connection_id: connection, model: STEER_MODEL }, idShape)).id;
  cutAgentId = (await dock.call('agent.create', { name: 'Interrupted', runtime: 'duckdock', connection_id: connection, model: CUT_MODEL }, idShape)).id;
  smallAgentId = (await dock.call('agent.create', { name: 'Cramped', runtime: 'duckdock', connection_id: connection, model: SMALL_MODEL }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(); rmSync(repo, { recursive: true, force: true }); rmSync(marks, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const settled = (id: string, requests: number, seen = asked) => until(async () => {
  const task = await taskOf(id);
  return seen.length >= requests && task && task.status !== 'running' && task.status !== 'ready' ? task : undefined;
}, WAIT_MS, 'the agent run to end');

test('a duckdock session is kept in the database and resumes after the server restarts', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Remember', description: 'Say what you see.', agent_id: agentId, start: true }, idShape);
  const first = await settled(task.id, 2);
  expect(JSON.stringify(asked[1]?.messages.at(-1))).toContain(m().askReport);
  const session = Object.values(z.record(z.string(), z.object({ id: z.string() })).parse(JSON.parse(first.sessions)))[0]?.id ?? '';
  expect(session).not.toBe('');
  await dock.restart();
  await dock.call('task.message', { id: task.id, text: 'And now?' }, z.unknown());
  await settled(task.id, 3);
  const again = asked[2];
  expect(again?.system[0]?.text).toBe(asked[0]?.system[0]?.text);
  expect(JSON.stringify(again?.messages)).toContain(FIRST_ANSWER);
  expect(again?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
  expect(JSON.stringify(again?.messages.at(-1))).toContain('And now?');
}, TEST_WITHIN_MS);

test('a duckdock run killed while a tool runs resumes after the restart with that call answered as interrupted', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Run slowly', description: 'Run the slow command.', agent_id: toolAgentId, start: true }, idShape);
  await until(async () => (existsSync(MARK) ? true : undefined), WAIT_MS, 'the slow command to start');
  await dock.restart();
  const after = await settled(task.id, 2, toolAsked);
  expect(refused).toEqual([]);
  expect(after.status).not.toBe('blocked');
  const resumed = toolAsked[1];
  expect(resumed?.messages.map((msg) => msg.role)).toEqual(['user', 'assistant', 'user', 'user']);
  expect(idsOf(resumed?.messages[2]?.content ?? [], 'tool_result')).toEqual(['toolu_slow']);
  expect(JSON.stringify(resumed?.messages[2]?.content)).toContain('outcome is unknown');
}, TEST_WITHIN_MS);

test('a message sent now reaches a running duckdock agent before its next model call, not after the run', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Listen', description: 'Work on the first file.', agent_id: steerAgentId, start: true }, idShape);
  await until(async () => (existsSync(WORKING) ? true : undefined), WAIT_MS, 'the agent to start working');
  expect((await taskOf(task.id))?.steers).toBe(true);
  await dock.call('task.message', { id: task.id, text: CORRECTION }, z.unknown());
  expect((await taskOf(task.id))?.pending_input).toBe(CORRECTION);
  await dock.call('task.steer', { id: task.id }, z.unknown());
  expect((await taskOf(task.id))?.pending_input).toBe(CORRECTION);
  writeFileSync(GO, '');
  await settled(task.id, 3, steerAsked);
  expect((await taskOf(task.id))?.pending_input).toBe('');
  expect(steerAsked).toHaveLength(3);
  expect(JSON.stringify(steerAsked[2]?.messages.at(-1))).toContain(m().askReport);
  const last = steerAsked[1]?.messages.at(-1);
  expect(last?.role).toBe('user');
  expect(JSON.stringify(last?.content)).toContain(CORRECTION);
  expect(idsOf(steerAsked[1]?.messages.at(-2)?.content ?? [], 'tool_result')).toEqual(['toolu_slow']);
}, TEST_WITHIN_MS);

test('a message sent now and not yet read by the agent survives a restart and reaches the resumed run', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Cut', description: 'Work on the first file.', agent_id: cutAgentId, start: true }, idShape);
  await until(async () => (existsSync(CUT_WORKING) ? true : undefined), WAIT_MS, 'the agent to start working');
  await dock.call('task.message', { id: task.id, text: CORRECTION }, z.unknown());
  await dock.call('task.steer', { id: task.id }, z.unknown());
  await dock.restart();
  await settled(task.id, 2, cutAsked);
  expect(JSON.stringify(cutAsked[1]?.messages)).toContain(CORRECTION);
}, TEST_WITHIN_MS);

test('a model whose configured window is too small is refused before DuckDock makes a working copy', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Cramped', description: 'Read the README.', agent_id: smallAgentId, start: true }, idShape);
  const blocked = await until(async () => { const now = await taskOf(task.id); return now?.status === 'blocked' ? now : undefined; }, WAIT_MS, 'the run to be refused');
  expect(blocked.status).toBe('blocked');
  expect(git(repo, 'branch', '--list', `duckdock/${task.id}*`)).toBe('');
  const db = new Database(join(dock.home, 'duckdock.db'), { readonly: true });
  const said = z.array(z.object({ text: z.string() })).parse(db.query('SELECT text FROM events WHERE task_id = ?').all(task.id));
  db.close();
  expect(said.some((e) => e.text.includes(m().windowTooSmall(SMALL_WINDOW, MIN_WINDOW_TOKENS)))).toBe(true);
  expect(said.some((e) => e.text.includes('on branch'))).toBe(false);
}, TEST_WITHIN_MS);
