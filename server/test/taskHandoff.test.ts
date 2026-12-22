import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 180_000;
const WAIT_MS = 60_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string(), stage_id: z.string().nullable(), called_by: z.string().nullable(), waiting: z.object({ kind: z.string() }).nullable() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const eventsShape = z.array(z.object({ text: z.string() }));
const askedShape = z.object({ messages: z.array(z.object({ role: z.string(), content: z.unknown() })) });
type Message = z.infer<typeof askedShape>['messages'][number];

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const opening = () => sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
const closing = (reason: string) => [sse('message_delta', { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }), sse('message_stop', { type: 'message_stop' })].join('');
const streamOf = (body: string) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
const said = (text: string) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('end_turn')].join(''));
const calls = (name: string, input: object) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `call-${name}`, name, input: {} } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('tool_use')].join(''));
const refused = () => new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'The study cannot be read' } }), { status: 400, headers: { 'content-type': 'application/json' } });

const ANSWER = 'The greeting is defined in greet.ts on line 3';
const HANDED = 'What it handed over';
const research = { answer: ANSWER, evidence: [{ file: 'greet.ts', line: 3, claim: 'export const greeting' }], unknowns: ['who else reads it'] };
const STUDY = 'Find where the greeting is defined';
const BROKEN_STUDY = 'Find what cannot be found';
const ASKS = 'Rename the greeting after a study';
const ASKS_BROKEN = 'Rename the farewell after a study';
const ASKS_BY_HAND = 'Rename the welcome after a study';
const PHASE_ONE = 'Study the greeting for the phase';
const PHASE_TWO = 'Build on the greeting study';
const PHASE_ONE_BROKEN = 'Find what cannot be found for the phase';
const PHASE_TWO_BLOCKED = 'Build on the broken study';

const results = (messages: Message[]) => messages.filter((one) => one.role === 'user' && JSON.stringify(one.content).includes('tool_result'));
const lastText = (messages: Message[]) => JSON.stringify(messages.at(-1)?.content ?? '');
const proposedId = (messages: Message[]) => /(?:Started|Proposed) as ([\w-]+)/.exec(JSON.stringify(results(messages).at(-1)?.content ?? ''))?.[1] ?? '';
function asker(study: string) {
  return (messages: Message[]): Response => {
    if (lastText(messages).includes(HANDED)) return report('Renamed it with the study in hand.');
    if (messages.some((one) => one.role === 'user' && JSON.stringify(one.content).includes(HANDED))) return said('Done.');
    const answered = results(messages).length;
    if (answered === 0) return calls('propose_task', { title: study, description: 'Where is the greeting defined? I need it to rename it.', agent: 'Fake researcher' });
    if (answered === 1) return calls('block_task', { kind: 'task', text: 'I need the study to rename the greeting', task_id: proposedId(messages) });
    return said('Waiting for the study.');
  };
}
const report = (summary: string, data?: object) => calls('report_result', { summary, ...(data ? { data } : {}) });
const answers = (messages: Message[]) => (results(messages).length ? said('Done.') : report('Found the greeting.', research));
const SCRIPTS: Record<string, (messages: Message[]) => Response> = {
  [ASKS]: asker(STUDY), [ASKS_BROKEN]: asker(BROKEN_STUDY), [ASKS_BY_HAND]: asker(STUDY),
  [STUDY]: answers, [PHASE_ONE]: answers,
  [BROKEN_STUDY]: refused, [PHASE_ONE_BROKEN]: refused,
  [PHASE_TWO]: (messages) => (results(messages).length ? said('Done.') : report('Built on it.')),
};
const seen: { title: string; text: string }[] = [];
const model = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (req) => {
    if (new URL(req.url).pathname !== '/v1/messages') return new Response('not found', { status: 404 });
    const { messages } = askedShape.parse(await req.json());
    const first = JSON.stringify(messages[0]?.content ?? '');
    const title = Object.keys(SCRIPTS).sort((a, b) => b.length - a.length).find((one) => first.includes(`Task: ${one}`));
    const script = title ? SCRIPTS[title] : undefined;
    if (title) seen.push({ title, text: JSON.stringify(messages) });
    return script ? script(messages) : said('Done.');
  },
});

let dock: Instance;
let repo: string;
let projectId: string;
let coder: string;
let researcher: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'greet.ts': 'export const one = 1;\n\nexport const greeting = "hello";\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Handoff' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off', agents_start: 'on' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  coder = (await dock.call('agent.create', { name: 'Fake coder', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
  researcher = (await dock.call('agent.create', { name: 'Fake researcher', read_only: true, runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(true); rmSync(repo, { recursive: true, force: true }); });

const tasks = async () => (await dock.get('/api/state', stateShape)).tasks;
const taskOf = async (id: string) => (await tasks()).find((t) => t.id === id);
const reaches = (id: string, status: string) => until(async () => { const task = await taskOf(id); return task?.status === status ? task : undefined; }, WAIT_MS, `the task to be ${status}`);
const feed = async (id: string) => (await dock.get(`/api/tasks/${id}/events`, eventsShape)).map((one) => one.text);
const childOf = (askerId: string) => until(async () => (await tasks()).find((t) => t.called_by === askerId), WAIT_MS, 'the study to be proposed');
const lastSeen = (title: string) => seen.filter((one) => one.title === title).at(-1)?.text ?? '';
const create = async (title: string, agent: string, extra: Record<string, unknown> = {}) => (await dock.call('task.create', { project_id: projectId, title, description: 'Rename the greeting to welcome.', agent_id: agent, start: true, ...extra }, idShape)).id;

test.if(sandboxReady())('a worker that hands a study to a Researcher waits and goes on with the answer it gets back', async () => {
  const askerId = await create(ASKS, coder);
  const child = await childOf(askerId);
  const done = await reaches(child.id, 'done');
  expect(done.stage_id).toBeNull();
  expect(await feed(child.id)).toContainEqual(expect.stringContaining(`An answer for the task "${ASKS}"`));
  await until(async () => (lastSeen(ASKS).includes(HANDED) ? true : undefined), WAIT_MS, 'the worker to be resumed');
  const given = lastSeen(ASKS);
  expect(given).toContain(ANSWER);
  expect(given).toContain('greet.ts');
  expect(given).toContain('who else reads it');
  expect(given).toContain(`(task ${child.id}): done`);
  expect(await feed(askerId)).toContainEqual(expect.stringContaining(`Handed the result of "${STUDY}" (done) to the agent.`));
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a study that fails releases the worker, which is told it failed and why, not that it is done', async () => {
  const askerId = await create(ASKS_BROKEN, coder);
  const child = await childOf(askerId);
  await reaches(child.id, 'blocked');
  await until(async () => (lastSeen(ASKS_BROKEN).includes(HANDED) ? true : undefined), WAIT_MS, 'the worker to be resumed');
  const given = lastSeen(ASKS_BROKEN);
  expect(given).toContain(`(task ${child.id}): failed`);
  expect(given).toContain('The study cannot be read');
  expect(given).toContain('go on from what you can read yourself');
  expect(given).not.toContain(`(task ${child.id}): done`);
  expect(await feed(askerId)).toContainEqual(expect.stringContaining(`Handed the result of "${BROKEN_STUDY}" (failed) to the agent.`));
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a task that starts after its needs is given what they handed over in its first prompt', async () => {
  const first = await create(PHASE_ONE, researcher);
  await reaches(first, 'review');
  await dock.call('task.approve', { id: first }, z.unknown());
  await reaches(first, 'done');
  const second = await create(PHASE_TWO, coder, { needs: [first] });
  await until(async () => (lastSeen(PHASE_TWO) ? true : undefined), WAIT_MS, 'the second phase to start');
  const given = lastSeen(PHASE_TWO);
  expect(given).toContain('This task starts after the tasks it needs');
  expect(given).toContain(ANSWER);
  expect(given).toContain(`(task ${first}): done`);
  expect(await feed(second)).toContainEqual(expect.stringContaining(`Handed the result of "${PHASE_ONE}" (done) to the agent.`));
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a phase that has not started keeps waiting when the task it needs fails', async () => {
  const first = await create(PHASE_ONE_BROKEN, researcher);
  const second = await create(PHASE_TWO_BLOCKED, coder, { needs: [first] });
  await reaches(first, 'blocked');
  const waiting = await taskOf(second);
  expect(waiting?.status).toBe('ready');
  expect(waiting?.stage_id).toBeNull();
  expect(lastSeen(PHASE_TWO_BLOCKED)).toBe('');
}, TEST_WITHIN_MS);

test.if(sandboxReady())('where agents do not start tasks, the study waits for a person to press Start and the worker says so', async () => {
  await dock.call('project.update', { id: projectId, agents_start: 'off' }, z.unknown());
  const askerId = await create(ASKS_BY_HAND, coder);
  const child = await childOf(askerId);
  await until(async () => ((await feed(askerId)).some((line) => line.includes('press Start')) ? true : undefined), WAIT_MS, 'the worker to say the study needs a start');
  expect(child.status).toBe('backlog');
  expect((await taskOf(child.id))?.waiting?.kind).toBe('start');
  await dock.call('task.update', { id: child.id, status: 'ready' }, z.unknown());
  await reaches(child.id, 'done');
  await until(async () => (lastSeen(ASKS_BY_HAND).includes(HANDED) ? true : undefined), WAIT_MS, 'the worker to be resumed');
  expect(lastSeen(ASKS_BY_HAND)).toContain(ANSWER);
}, TEST_WITHIN_MS);
