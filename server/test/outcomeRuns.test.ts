import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { TASK_AGENT } from '../src/shapes/steps.shared.js';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string(), branch: z.string().nullable(), worktree: z.string().nullable(), report: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const heldShape = z.object({ held: z.object({ text: z.string() }).nullish() });
const askedShape = z.object({ messages: z.array(z.object({ role: z.string(), content: z.unknown() })) });

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const opening = () => sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
const closing = (reason: string) => [sse('message_delta', { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }), sse('message_stop', { type: 'message_stop' })].join('');
const streamOf = (body: string) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
const said = (text: string) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('end_turn')].join(''));
const calls = (name: string, input: object) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `call-${name}`, name, input: {} } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('tool_use')].join(''));
const PROTOTYPE = 'Prototype the shortcut';
const answered = (messages: z.infer<typeof askedShape>['messages']) => messages.filter((one) => one.role === 'user' && JSON.stringify(one.content).includes('tool_result')).length;
const model = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (req) => {
    if (new URL(req.url).pathname !== '/v1/messages') return new Response('not found', { status: 404 });
    const { messages } = askedShape.parse(await req.json());
    const step = answered(messages);
    if (JSON.stringify(messages[0]?.content ?? '').includes(PROTOTYPE)) return step === 0 ? calls('Write', { file_path: 'shortcut.txt', content: '@daily\n' }) : step === 1 ? calls('report_result', { summary: 'It is feasible.' }) : said('Done.');
    return step === 0 ? calls('report_result', { summary: 'Read it; nothing to change.' }) : said('Done.');
  },
});

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Outcome runs' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off', check_command: 'true' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  await dock.call('agent.create', { name: 'Fake coder', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape);
  await dock.call('agent.create', { name: 'Fake researcher', read_only: true, runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape);
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(true); rmSync(repo, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const waiting = (id: string) => until(async () => { const task = await taskOf(id); return task?.status === 'review' ? task : undefined; }, WAIT_MS, 'the task to wait for the person');
const finished = (id: string) => until(async () => { const task = await taskOf(id); return task?.status === 'done' ? task : undefined; }, WAIT_MS, 'the task to be done');
const agentOf = async (name: string) => (await dock.get('/api/state', z.object({ agents: z.array(z.object({ id: z.string(), name: z.string() })) }))).agents.find((a) => a.name === name)?.id ?? '';
const ranBy = (taskId: string) => {
  const db = new Database(join(dock.home, 'duckdock.db'), { readonly: true });
  try { return z.array(z.object({ agent_name: z.string() })).parse(db.query('SELECT agent_name FROM runs WHERE task_id = ?').all(taskId)).map((r) => r.agent_name); } finally { db.close(); }
};

test.if(sandboxReady())('a work step set to the task\'s agent is worked by the agent the task names', async () => {
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Look then decide', steps: [{ name: 'Look', type: 'work', agent: TASK_AGENT }, { name: 'Person', type: 'human' }] }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Look with the researcher', pipeline: pipeline.id, agent_id: await agentOf('Fake researcher'), start: true }, idShape);
  await waiting(task.id);
  expect(ranBy(task.id)).toEqual(['Fake researcher']);
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a work step set to the task\'s agent on a task with no agent is worked by the agent of the project\'s default for changes', async () => {
  const usual = await dock.call('pipeline.save', { project_id: projectId, name: 'Usual changes', steps: [{ name: 'Change', type: 'work', agent: 'Fake coder' }, { name: 'Person', type: 'human' }] }, idShape);
  await dock.call('project.pipeline', { project_id: projectId, pipeline: usual.id }, z.unknown());
  try {
    const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Anyone looks', steps: [{ name: 'Look', type: 'work', agent: TASK_AGENT, limits: { files: 'read' } }, { name: 'Person', type: 'human' }] }, idShape);
    const task = await dock.call('task.create', { project_id: projectId, title: 'Look with whoever writes', pipeline: pipeline.id, start: true }, idShape);
    await waiting(task.id);
    expect(ranBy(task.id)).toEqual(['Fake coder']);
  } finally { await dock.call('project.pipeline', { project_id: projectId, pipeline: null }, z.unknown()); }
}, TEST_WITHIN_MS);

test('a pipeline whose work steps name their agent refuses a task that picks another, and takes the same one', async () => {
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Coder looks', steps: [{ name: 'Look', type: 'work', agent: 'Fake coder' }, { name: 'Person', type: 'human' }] }, idShape);
  const refused = await dock.call('task.create', { project_id: projectId, title: 'Look with the researcher anyway', pipeline: pipeline.id, agent_id: await agentOf('Fake researcher') }, idShape).then(() => '', (e: unknown) => String(e));
  expect(refused).toContain('this pipeline sets who works its steps');
  const same = await dock.call('task.create', { project_id: projectId, title: 'Look with the coder', pipeline: pipeline.id, agent_id: await agentOf('Fake coder') }, idShape);
  expect(same.id).not.toBe('');
}, TEST_WITHIN_MS);

test.if(sandboxReady())('the agent a task names also does the work steps set to the task\'s agent in the branches its pipeline forks into', async () => {
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Two looks', steps: [
    { name: 'Split', type: 'condition', settings: { checks: JSON.stringify([{ left: 'a', operator: 'equals', right: 'a' }]) }, next: { pass: ['Look one', 'Look two'], no: 'done' } },
    { name: 'Look one', type: 'work', agent: TASK_AGENT, limits: { files: 'read' }, next: { pass: 'Meet' } },
    { name: 'Look two', type: 'work', agent: TASK_AGENT, limits: { files: 'read' }, next: { pass: 'Meet' } },
    { name: 'Meet', type: 'join' },
    { name: 'Person', type: 'human' },
  ] }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Look twice with the researcher', pipeline: pipeline.id, agent_id: await agentOf('Fake researcher'), start: true }, idShape);
  await waiting(task.id);
  const db = new Database(join(dock.home, 'duckdock.db'), { readonly: true });
  try {
    const names = z.array(z.object({ agent_name: z.string() })).parse(db.query('SELECT r.agent_name FROM runs r JOIN tasks t ON t.id = r.task_id WHERE t.called_by = ?').all(task.id)).map((r) => r.agent_name);
    expect(names).toEqual(['Fake researcher', 'Fake researcher']);
  } finally { db.close(); }
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a work step that only read makes no copy for the check after it, and its result is accepted plainly', async () => {
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Read then check', steps: [{ name: 'Read', type: 'work', agent: 'Fake coder', limits: { files: 'read' } }, { name: 'Check', type: 'check' }, { name: 'Person', type: 'human' }] }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Only read', pipeline: pipeline.id, start: true }, idShape);
  const waits = await waiting(task.id);
  expect(waits.worktree).toBeNull();
  expect(heldShape.parse(JSON.parse(waits.report)).held?.text).toBe('No changes to the code. Read the result and accept it.');
  await dock.call('task.approve', { id: task.id }, z.unknown());
  const done = await finished(task.id);
  expect(done.worktree).toBeNull();
  expect(git(repo, 'branch', '--list', 'duckdock/*')).toBe('');
}, TEST_WITHIN_MS);

test.if(sandboxReady())('accepting the result of a task that changed no files confirms the pages it wrote and the ones it proposed', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Write down the finding', agent_id: await agentOf('Fake researcher'), start: true }, idShape);
  await waiting(task.id);
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run("INSERT INTO memory (id, project_id, kind, title, body, author, task_id, created, updated, origin, confirmed) VALUES ('finding', ?, 'note', 'Finding', 'What was found.', 'Fake researcher', ?, ?, ?, 'agent', 0)", [projectId, task.id, Date.now(), Date.now()]);
  db.run("INSERT INTO memory_proposals (id, project_id, task_id, kind, title, body, author, created) VALUES ('proposed', ?, ?, 'note', 'Proposed', 'What should be known.', 'Fake researcher', ?)", [projectId, task.id, Date.now()]);
  db.close();
  await dock.call('task.approve', { id: task.id }, z.unknown());
  await finished(task.id);
  const check = new Database(join(dock.home, 'duckdock.db'), { readonly: true });
  try { expect(z.array(z.object({ id: z.string(), confirmed: z.number() })).parse(check.query("SELECT id, confirmed FROM memory WHERE id IN ('finding', 'proposed') ORDER BY id").all())).toEqual([{ id: 'finding', confirmed: 1 }, { id: 'proposed', confirmed: 1 }]); } finally { check.close(); }
}, TEST_WITHIN_MS);

test.if(sandboxReady())('accepting a spike merges nothing, removes its branch and keeps a snapshot of the work', async () => {
  const spike = await dock.call('pipeline.from_template', { template: 'spike', agents: { prototype: 'Fake coder' } }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: PROTOTYPE, pipeline: spike.id, changes_files: true, start: true }, idShape);
  const waits = await waiting(task.id);
  expect(waits.branch).toStartWith('duckdock/');
  await dock.call('task.approve', { id: task.id }, z.unknown());
  const done = await finished(task.id);
  expect(done.branch).toBeNull();
  expect(git(repo, 'branch', '--list', 'duckdock/*')).toBe('');
  expect(git(repo, 'for-each-ref', '--format=%(refname)', 'refs/duckdock/snapshots')).toContain(task.id);
  expect(git(repo, 'show', 'main:README.md')).toBe('x');
  expect(z.object({ decided: z.object({ text: z.string() }) }).parse(JSON.parse(done.report)).decided.text).toContain('snapshot');
}, TEST_WITHIN_MS);
