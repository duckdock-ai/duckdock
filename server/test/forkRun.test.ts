import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { TASK_AGENT } from '../src/shapes/steps.shared.js';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 180_000;
const WAIT_MS = 120_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string(), title: z.string(), branch: z.string().nullable(), called_by: z.string().nullable(), lane: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const runShape = z.array(z.object({ steps: z.array(z.object({ name: z.string(), status: z.string(), outcome: z.string().nullable(), output: z.string() })) }));
const askedShape = z.object({ system: z.unknown().optional(), messages: z.array(z.object({ role: z.string(), content: z.unknown() })) });

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const opening = () => sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
const closing = (reason: string) => [sse('message_delta', { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }), sse('message_stop', { type: 'message_stop' })].join('');
const streamOf = (body: string) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
const said = (text: string) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('end_turn')].join(''));
const calls = (name: string, input: object) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `call-${name}`, name, input: {} } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('tool_use')].join(''));

const COUNCIL = 'Which number is the best';
const WRITING = 'Write two files at once';
const SKIPPING = 'Skip a branch';
const report = (summary: string) => calls('report_result', { summary });
const answered = (messages: z.infer<typeof askedShape>['messages']) => messages.filter((one) => one.role === 'user' && JSON.stringify(one.content).includes('tool_result')).length;
const asked: string[] = [];
const PROPOSALS: Record<string, string> = { 'Proposer One': 'Seven, because it is prime.', 'Proposer Two': 'Ten, because it is round.', 'Proposer Three': 'Three, because it is small.' };
const WRITES: Record<string, string> = { 'Writer Left': 'left.txt', 'Writer Right': 'right.txt' };
function scripted(body: string, turn: number): Response {
  const proposer = Object.keys(PROPOSALS).find((name) => body.includes(`· ${name}`));
  if (proposer) return turn === 0 ? report(PROPOSALS[proposer] ?? '') : said('Done.');
  if (body.includes('· Judge')) return turn === 0 ? report('I vote for A.') : said('Done.');
  if (body.includes('Write the final answer')) return turn === 0 ? report('Seven.') : said('Done.');
  const writer = Object.keys(WRITES).find((name) => body.includes(`· ${name}`));
  if (writer) return turn === 0 ? calls('Write', { file_path: WRITES[writer], content: `${writer}\n` }) : turn === 1 ? report(`Wrote ${WRITES[writer]}.`) : said('Done.');
  return said('Done.');
}
const model = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (req) => {
    if (new URL(req.url).pathname !== '/v1/messages') return new Response('not found', { status: 404 });
    const body = await req.text();
    const { messages } = askedShape.parse(JSON.parse(body));
    const whole = JSON.stringify(messages[0]?.content ?? '');
    const first = whole.slice(Math.max(0, whole.indexOf(String.raw`\n\n---\n\n`)));
    asked.push(body);
    return scripted(first, answered(messages));
  },
});

let dock: Instance;
let repo: string;
let projectId: string;
let reader: string;
let writer: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Forks' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off', slots: 4 }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  reader = (await dock.call('agent.create', { name: 'Fake thinker', read_only: true, runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
  writer = (await dock.call('agent.create', { name: 'Fake writer', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(true); rmSync(repo, { recursive: true, force: true }); });

const tasks = async () => (await dock.get('/api/state', stateShape)).tasks;
const saidShape = z.array(z.object({ task_id: z.string(), text: z.string() }));
const stoppedWith = async (one: z.infer<typeof taskShape>) => {
  const family = (await tasks()).filter((t) => t.id === one.id || t.called_by === one.id);
  const said = await Promise.all(family.map(async (t) => (await dock.get(`/api/tasks/${t.id}/events`, saidShape)).map((e) => `${t.title} [${t.status}]: ${e.text}`)));
  return new Error(`"${one.title}" stopped instead of finishing:\n${said.flat().join('\n')}`);
};
const done = (id: string) => until(async () => {
  const one = (await tasks()).find((t) => t.id === id);
  if (one?.status === 'blocked') throw await stoppedWith(one);
  return one?.status === 'done' ? one : undefined;
}, WAIT_MS, 'the task to be done');
const stepsOf = async (id: string) => (await dock.get(`/api/tasks/${id}/runs`, runShape)).flatMap((run) => run.steps);
const outputOf = async (id: string, step: string) => JSON.parse((await stepsOf(id)).findLast((one) => one.name === step)?.output ?? 'null');
const graphOf = (stages: object[], edges: object[]) => ({ stages, edges });
const work = (id: string, agent: string, extra: object = {}) => ({ id, name: id.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), kind: 'work', agent_id: agent, ...extra });

test('a council forks to three proposers at once, judges see the proposals blind, and the final step reads the votes', async () => {
  const proposers = ['proposer-one', 'proposer-two', 'proposer-three'].map((id) => work(id, reader, { limits: { files: 'read' } }));
  const judges = ['judge-one', 'judge-two'].map((id) => work(id, reader, { limits: { files: 'read' } }));
  const stages = [...proposers, { id: 'proposals', name: 'Proposals', kind: 'join', settings: { blind: 'on', ask: 'Vote for the best proposal by its label.' } }, ...judges, { id: 'votes', name: 'Votes', kind: 'join', settings: { gather: 'fields', ask: 'Proposals:\n{{step.Proposals.text}}\n\nWrite the final answer from the votes below.' } }, work('final', reader, { limits: { files: 'read' } })];
  const edges = [...proposers.map((p) => ({ from: '$start', to: p.id, on: 'pass' })), ...proposers.map((p) => ({ from: p.id, to: 'proposals', on: 'pass' })), ...judges.map((j) => ({ from: 'proposals', to: j.id, on: 'pass' })), ...judges.map((j) => ({ from: j.id, to: 'votes', on: 'pass' })), { from: 'votes', to: 'final', on: 'pass' }, { from: 'final', to: '$end', on: 'pass' }];
  const flow = await dock.call('pipeline.graph', { name: 'Council', ...graphOf(stages, edges) }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: COUNCIL, description: 'Pick one number.', pipeline: flow.id, start: true }, idShape);
  await done(task.id);
  const children = (await tasks()).filter((one) => one.called_by === task.id);
  expect(children.map((one) => one.title.split(' · ')[1]).sort()).toEqual(['Judge One', 'Judge Two', 'Proposer One', 'Proposer Three', 'Proposer Two']);
  const proposals = await outputOf(task.id, 'Proposals');
  expect(proposals.branches.map((one: { label: string }) => one.label)).toEqual(['A', 'B', 'C']);
  expect(proposals.branches.every((one: object) => !('step' in one) && !('task' in one))).toBe(true);
  expect(proposals.text).toContain('Seven, because it is prime.');
  const judged = asked.filter((body) => body.includes('· Judge'));
  expect(judged.length).toBeGreaterThan(0);
  for (const body of judged) {
    expect(body).toContain('Vote for the best proposal by its label.');
    expect(body).toContain('Ten, because it is round.');
    expect(body).not.toContain('Proposer');
  }
  const votes = await outputOf(task.id, 'Votes');
  expect(votes.arrived).toBe(2);
  expect(votes.fields.summary).toEqual(['I vote for A.', 'I vote for A.']);
  const final = asked.find((body) => body.includes('Write the final answer'));
  expect(final).toContain('Three, because it is small.');
  expect(final).toContain('I vote for A.');
}, TEST_WITHIN_MS);

const eventShape = z.array(z.object({ kind: z.string(), detail: z.string().nullish() }));
const movesOf = async (id: string) => (await dock.get(`/api/tasks/${id}/events`, eventShape)).filter((one) => one.kind === 'status').map((one) => z.object({ from: z.string(), to: z.string() }).parse(JSON.parse(one.detail ?? '{}')));

test('a task that waits for its branches stays in progress instead of moving back to the queue on every wake', async () => {
  const stages = [{ id: 'one', name: 'One', kind: 'command', settings: { command: 'sleep 1' } }, { id: 'two', name: 'Two', kind: 'command', settings: { command: 'sleep 2' } }, { id: 'met', name: 'Met', kind: 'join' }];
  const edges = [{ from: '$start', to: 'one', on: 'pass' }, { from: '$start', to: 'two', on: 'pass' }, { from: 'one', to: 'met', on: 'pass' }, { from: 'one', to: '$end', on: 'fail' }, { from: 'two', to: 'met', on: 'pass' }, { from: 'two', to: '$end', on: 'fail' }, { from: 'met', to: '$end', on: 'pass' }];
  const flow = await dock.call('pipeline.graph', { name: 'Steady', ...graphOf(stages, edges) }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Wait steadily', pipeline: flow.id, start: true }, idShape);
  await done(task.id);
  expect((await movesOf(task.id)).map((one) => `${one.from}>${one.to}`)).toEqual(['backlog>ready', 'ready>running', 'running>done']);
}, TEST_WITHIN_MS);

test('a branch that ends before the join reaches it as skipped, and the join does not wait for it', async () => {
  const stages = [{ id: 'gate', name: 'Gate', kind: 'condition', settings: { checks: JSON.stringify([{ left: '{{task.title}}', operator: 'equals', right: 'never' }]) } }, { id: 'echo', name: 'Echo', kind: 'command', settings: { command: 'true' } }, { id: 'meet', name: 'Meet', kind: 'join' }];
  const edges = [{ from: '$start', to: 'gate', on: 'pass' }, { from: '$start', to: 'echo', on: 'pass' }, { from: 'gate', to: 'meet', on: 'pass' }, { from: 'gate', to: '$end', on: 'no' }, { from: 'echo', to: 'meet', on: 'pass' }, { from: 'echo', to: '$end', on: 'fail' }, { from: 'meet', to: '$end', on: 'pass' }];
  const flow = await dock.call('pipeline.graph', { name: 'Skipping', ...graphOf(stages, edges) }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: SKIPPING, pipeline: flow.id, start: true }, idShape);
  await done(task.id);
  const meet = await outputOf(task.id, 'Meet');
  expect([meet.arrived, meet.skipped]).toEqual([1, 1]);
  expect(meet.branches.map((one: { label: string; state: string }) => [one.label, one.state])).toEqual([['Gate', 'skipped'], ['Echo', 'arrived']]);
}, TEST_WITHIN_MS);

test('two writing branches work in their own copies and the join brings both changes into the task', async () => {
  const stages = [work('writer-left', writer), work('writer-right', writer), { id: 'both', name: 'Both', kind: 'join', settings: { files: 'together' } }];
  const edges = [{ from: '$start', to: 'writer-left', on: 'pass' }, { from: '$start', to: 'writer-right', on: 'pass' }, { from: 'writer-left', to: 'both', on: 'pass' }, { from: 'writer-right', to: 'both', on: 'pass' }, { from: 'both', to: '$end', on: 'pass' }, { from: 'both', to: '$end', on: 'conflict' }];
  const flow = await dock.call('pipeline.graph', { name: 'Writing', ...graphOf(stages, edges) }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: WRITING, pipeline: flow.id, start: true }, idShape);
  const finished = await done(task.id);
  const children = (await tasks()).filter((one) => one.called_by === task.id);
  expect(new Set(children.map((one) => one.branch)).size).toBe(2);
  expect(finished.branch).toStartWith('duckdock/');
  expect(git(repo, 'show', `${finished.branch}:left.txt`)).toBe('Writer Left');
  expect(git(repo, 'show', `${finished.branch}:right.txt`)).toBe('Writer Right');
  for (const child of children) expect(git(repo, 'branch', '--list', child.branch ?? '')).toBe('');
}, TEST_WITHIN_MS);

test('a join that keeps the branches apart lets a later take duck bring in only the chosen one', async () => {
  const stages = [work('writer-left', writer), work('writer-right', writer), { id: 'apart', name: 'Apart', kind: 'join' }, { id: 'pick', name: 'Pick', kind: 'take', settings: { take: 'Writer Right' } }];
  const edges = [{ from: '$start', to: 'writer-left', on: 'pass' }, { from: '$start', to: 'writer-right', on: 'pass' }, { from: 'writer-left', to: 'apart', on: 'pass' }, { from: 'writer-right', to: 'apart', on: 'pass' }, { from: 'apart', to: 'pick', on: 'pass' }, { from: 'pick', to: '$end', on: 'pass' }, { from: 'pick', to: '$end', on: 'conflict' }];
  const flow = await dock.call('pipeline.graph', { name: 'Apart', ...graphOf(stages, edges) }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: `${WRITING} apart`, pipeline: flow.id, start: true }, idShape);
  const finished = await done(task.id);
  expect(git(repo, 'show', `${finished.branch}:right.txt`)).toBe('Writer Right');
  expect(() => git(repo, 'show', `${finished.branch}:left.txt`)).toThrow();
  const children = (await tasks()).filter((one) => one.called_by === task.id);
  for (const child of children) expect(git(repo, 'branch', '--list', child.branch ?? '')).toContain(child.branch ?? '');
}, TEST_WITHIN_MS);

test('a pipeline made from the council template is an own copy whose start forks to three proposals', async () => {
  const made = await dock.call('pipeline.from_template', { template: 'council', name: 'My council' }, z.object({ id: z.string(), name: z.string(), edges: z.array(z.object({ from: z.string(), to: z.string(), on: z.string() })), stages: z.array(z.object({ id: z.string(), kind: z.string(), agent_id: z.string() })) }));
  expect(made.name).toBe('My council');
  expect(made.edges.filter((e) => e.from === '$start').map((e) => e.to)).toEqual(['propose_1', 'propose_2', 'propose_3']);
  expect(made.stages.filter((s) => s.kind === 'work').every((s) => s.agent_id !== '' && s.agent_id !== TASK_AGENT)).toBe(true);
}, TEST_WITHIN_MS);

test('a generic template leaves its work steps to the task\'s agent and keeps its reviewers named', async () => {
  const stageShape = z.object({ stages: z.array(z.object({ id: z.string(), kind: z.string(), agent_id: z.string() })) });
  const agentsOf = async (template: string) => Object.fromEntries((await dock.call('pipeline.from_template', { template }, stageShape)).stages.map((s) => [s.id, s.agent_id]));
  const reviewers = await agentsOf('three_reviewers');
  expect(reviewers.author).toBe(TASK_AGENT);
  expect([reviewers.review_1, reviewers.review_2, reviewers.review_3].every((id) => id !== '' && id !== TASK_AGENT)).toBe(true);
  expect((await agentsOf('code_pr_watch')).code).toBe(TASK_AGENT);
  expect((await agentsOf('decision')).options).toBe(TASK_AGENT);
  expect((await agentsOf('spike')).prototype).toBe(TASK_AGENT);
}, TEST_WITHIN_MS);
