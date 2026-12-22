import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const UNFINISHED = 'Add subtract, but the edit fails';
const UNREPORTED = 'Stop without a report';
const FINISHED = 'Write the notes and finish';
const LEFT = 'The edit did not apply: the text to replace is not in calc.py.';
const LAST_WORDS = 'Not finished.';
const CLAIMED_CHECK = 'make test';

const idShape = z.object({ id: z.string() });
const waitingShape = z.object({ kind: z.string(), why: z.string() }).nullable().optional();
const evidenceShape = z.object({ kind: z.string(), state: z.string(), items: z.array(z.string()) });
const taskShape = z.object({ id: z.string(), status: z.string(), waiting: waitingShape, evidence: z.array(evidenceShape).optional() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const eventsShape = z.array(z.object({ kind: z.string(), text: z.string() }));
const outputsShape = z.record(z.string(), z.object({ files: z.array(z.string()) }));
const reportShape = z.object({ unfound: z.object({ files: z.array(z.string()), commands: z.array(z.string()), tasks: z.array(z.string()) }).nullable() });
const askedShape = z.object({ messages: z.array(z.object({ role: z.string(), content: z.unknown() })) });
type Message = z.infer<typeof askedShape>['messages'][number];

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const opening = () => sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
const closing = (reason: string) => [sse('message_delta', { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }), sse('message_stop', { type: 'message_stop' })].join('');
const streamOf = (body: string) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
const said = (text: string) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('end_turn')].join(''));
const calls = (name: string, input: object) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `call-${name}-${Date.now()}`, name, input: {} } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('tool_use')].join(''));

const unfinishedSteps = [
  () => calls('Write', { file_path: 'NOTES.md', content: 'notes\n' }),
  () => calls('Edit', { file_path: 'calc.py', old_string: 'def missing():', new_string: 'def subtract(a, b):\n    return a - b\n' }),
  () => calls('report_result', { summary: 'Tried to add subtract.', unfinished: LEFT, changed_files: ['calc.py', 'NOTES.md'], checks: [{ command: CLAIMED_CHECK, passed: true }] }),
];
const unreportedSteps = [() => calls('Write', { file_path: 'DRAFT.md', content: 'draft\n' })];
const finishedSteps = [
  () => calls('Write', { file_path: 'DONE.md', content: 'done\n' }),
  () => calls('report_result', { summary: 'Wrote the notes.', unfinished: 'nothing', also_changed: 'nothing', unverified: 'nothing' }),
];

function nextOf(messages: Message[]): Response {
  const whole = JSON.stringify(messages);
  const turn = messages.filter((one) => one.role === 'assistant').length;
  const steps = whole.includes(UNFINISHED) ? unfinishedSteps : whole.includes(UNREPORTED) ? unreportedSteps : finishedSteps;
  const step = steps[turn];
  return step ? step() : said(whole.includes(UNREPORTED) ? LAST_WORDS : 'Done.');
}

const model = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (req) => (new URL(req.url).pathname === '/v1/messages' ? nextOf(askedShape.parse(await req.json()).messages) : new Response('not found', { status: 404 })),
});

let dock: Instance;
let repo: string;
let projectId: string;
let coder: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'calc.py': 'def add(a, b):\n    return a + b\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Calc' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  coder = (await dock.call('agent.create', { name: 'Fake coder', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(true); rmSync(repo, { recursive: true, force: true }); });

async function waitingTask(title: string) {
  const made = await dock.call('task.create', { project_id: projectId, title, description: title, agent_id: coder, start: true }, idShape);
  return until(async () => (await dock.get('/api/state', stateShape)).tasks.find((one) => one.id === made.id && one.status === 'review'), WAIT_MS, `${title} to wait for a person`);
}

test('work the agent reports as not finished waits as not finished, with its reason, and lists only what git changed', async () => {
  const task = await waitingTask(UNFINISHED);
  expect(task.waiting?.kind).toBe('unfinished');
  expect(task.waiting?.why).toContain(LEFT);
  const outputs = await dock.call('task.outputs', { ids: [task.id] }, outputsShape);
  expect(outputs[task.id]?.files).toEqual(['NOTES.md']);
  const links = task.evidence?.find((one) => one.kind === 'links');
  expect(links?.state).toBe('failed');
  expect(links?.items).toEqual(['calc.py', CLAIMED_CHECK]);
  const report = await dock.call('task.report', { id: task.id }, reportShape);
  expect(report.unfound).toEqual({ files: ['calc.py'], commands: [CLAIMED_CHECK], tasks: [] });
  const told = (await dock.get(`/api/tasks/${task.id}/events`, eventsShape)).find((event) => event.kind === 'agent' && event.text.includes(CLAIMED_CHECK));
  expect(told?.text).not.toContain('✓');
  expect(told?.text).toContain('the agent says it passed');
}, TEST_WITHIN_MS);

test('work that ends without a report is not shown as done: it waits with the agent\'s last words', async () => {
  const task = await waitingTask(UNREPORTED);
  expect(task.waiting?.kind).toBe('unreported');
  expect(task.waiting?.why).toContain(LAST_WORDS);
}, TEST_WITHIN_MS);

test('work reported with nothing left waits to be accepted as done', async () => {
  const task = await waitingTask(FINISHED);
  expect(task.waiting?.kind).toBe('accept');
}, TEST_WITHIN_MS);
