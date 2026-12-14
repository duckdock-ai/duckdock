import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { git, repository, startInstance, until, type Instance } from './instance.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const idShape = z.object({ id: z.string() });
const shownShape = z.object({ kind: z.string(), state: z.string(), open: z.number().nullable(), head: z.string(), uncommitted: z.boolean(), level: z.string(), sources: z.array(z.string()) });
const recordShape = z.object({ kind: z.string(), source: z.string(), status: z.string(), head: z.string(), tree: z.string(), base: z.string(), stale: z.number(), data: z.record(z.string(), z.unknown()) });
const evidenceShape = z.object({ kinds: z.array(shownShape), records: z.array(recordShape) });
const taskShape = z.object({ id: z.string(), status: z.string(), branch: z.string().nullable(), worktree: z.string().nullable(), evidence: z.array(shownShape).optional() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const askedShape = z.object({ system: z.unknown().optional(), tools: z.array(z.object({ name: z.string() })).optional(), messages: z.array(z.object({ role: z.string(), content: z.unknown() })) });

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const opening = () => sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
const closing = (reason: string) => [sse('message_delta', { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }), sse('message_stop', { type: 'message_stop' })].join('');
const streamOf = (body: string) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
const said = (text: string) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('end_turn')].join(''));
const calls = (name: string, input: object) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `call-${name}`, name, input: {} } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('tool_use')].join(''));
const plainAnswer = (text: string) => Response.json({ id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [{ type: 'text', text }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } });

const REVIEWED = 'Review the greeting';
const GOALS = 'Write the hello file';
const PLAIN_ROUTE = 'Write the plain file';
const REVIEW_TWICE = 'Review until the name is right';
const SERVED = 'Write the served file';
const firstAsked = new Map<string, string>();
const FINDINGS = [{ file: 'hello.txt', line: 1, severity: 'minor', text: 'Say hello in full' }, { file: 'hello.txt', severity: 'minor', text: 'End with a newline' }];
const SCRIPTS: Record<string, (n: number) => Response> = {
  [REVIEWED]: (n) => (n === 0 ? calls('submit_review', { verdict: 'pass', summary: 'The greeting is fine.', findings: FINDINGS }) : said('Done.')),
  [PLAIN_ROUTE]: (n) => (n === 0 ? calls('Write', { file_path: 'plain.txt', content: 'plain\n' }) : n === 1 ? calls('report_result', { summary: 'Wrote plain.txt.' }) : said('Done.')),
  [GOALS]: (n) => (n === 0 ? calls('Write', { file_path: 'hello.txt', content: 'hello\n' }) : n === 1 ? calls('report_result', { summary: 'Wrote hello.txt.', criteria: [{ text: 'hello.txt says hello', met: true, evidence: 'hello.txt line 1' }] }) : said('Done.')),
};
const writeAgain = (messages: z.infer<typeof askedShape>['messages']): Response => {
  const lastSaid = JSON.stringify(messages.filter((one) => one.role === 'assistant').at(-1)?.content ?? '');
  if (!JSON.stringify(messages.at(-1)?.content ?? '').includes('tool_result')) return calls('Write', { file_path: 'r2.txt', content: `round ${messages.length}\n` });
  return lastSaid.includes('report_result') ? said('Done.') : calls('report_result', { summary: 'Wrote r2.txt.' });
};
const reviewTwice = (messages: z.infer<typeof askedShape>['messages']): Response => {
  if (JSON.stringify(messages.at(-1)?.content ?? '').includes('tool_result')) return said('Done.');
  const rounds = messages.filter((one) => one.role === 'assistant' && JSON.stringify(one.content).includes('submit_review')).length;
  return rounds === 0
    ? calls('submit_review', { verdict: 'changes', summary: 'The file name is unclear.', findings: [{ file: 'r2.txt', line: 1, severity: 'major', text: 'Name the output file after what it holds' }] })
    : calls('submit_review', { verdict: 'pass', summary: 'Fixed.' });
};
const answered = (messages: z.infer<typeof askedShape>['messages']) => messages.filter((one) => one.role === 'user' && JSON.stringify(one.content).includes('tool_result')).length;
const model = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: async (req) => {
    if (new URL(req.url).pathname !== '/v1/messages') return new Response('not found', { status: 404 });
    const asked = askedShape.parse(await req.json());
    if (JSON.stringify(asked.system ?? '').includes('You are the doubter')) return plainAnswer('NOTHING');
    const first = JSON.stringify(asked.messages[0]?.content ?? '');
    if (first.includes(SERVED) && !firstAsked.has(SERVED)) firstAsked.set(SERVED, first);
    if (first.includes(REVIEW_TWICE)) return asked.tools?.some((one) => one.name === 'submit_review') ? reviewTwice(asked.messages) : writeAgain(asked.messages);
    const title = Object.keys(SCRIPTS).find((one) => first.includes(one));
    const script = title ? SCRIPTS[title] : undefined;
    return script ? script(answered(asked.messages)) : said('Done.');
  },
});

let dock: Instance;
let repo: string;
let projectId: string;
let coder: string;
let reviewer: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Evidence' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off', check_command: 'true' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  await dock.call('settings.set', { doubt_connection: connection, doubt_model: 'fake' }, z.unknown());
  coder = (await dock.call('agent.create', { name: 'Fake coder', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
  reviewer = (await dock.call('agent.create', { name: 'Fake reviewer', read_only: true, runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(true); rmSync(repo, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const waiting = (id: string) => until(async () => { const task = await taskOf(id); return task?.status === 'review' ? task : undefined; }, WAIT_MS, 'the task to wait for the person');
const evidenceOf = (taskId: string) => dock.call('evidence.of', { task_id: taskId }, evidenceShape);
const kindOf = async (taskId: string, kind: string) => (await evidenceOf(taskId)).kinds.find((one) => one.kind === kind);

async function started(name: string, steps: object[]) {
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name, purpose: 'Evidence.', steps }, idShape);
  const task = await dock.call('task.create', { project_id: projectId, title: name, pipeline: pipeline.id, start: true }, idShape);
  return waiting(task.id);
}

test('DuckDock commits the work a step left and the project check records evidence bound to that commit, shown in the task', async () => {
  const task = await started('Checked once', [{ name: 'Write', type: 'command', settings: { command: 'echo one > a.txt' } }, { name: 'Check', type: 'check' }, { name: 'Agree', type: 'human' }]);
  const { kinds, records } = await evidenceOf(task.id);
  expect(kinds).toEqual([{ kind: 'check', state: 'passed', open: null, head: expect.any(String), uncommitted: false, level: '', sources: ['check'] }]);
  expect(git(task.worktree ?? '', 'status', '--porcelain').trim()).toBe('');
  expect(git(repo, 'log', '-1', '--format=%an %s', task.branch ?? '').trim()).toBe('DuckDock Checked once');
  const record = records[0];
  expect(record?.head).toBe(git(repo, 'rev-parse', task.branch ?? '').trim());
  expect(record?.base).toBe(git(repo, 'rev-parse', 'main').trim());
  expect(record?.tree).toBe(git(task.worktree ?? '', 'write-tree').trim());
  expect(record?.data.command).toBe('true');
  expect(task.evidence?.map((one) => [one.kind, one.state])).toEqual([['check', 'passed']]);
}, TEST_WITHIN_MS);

test('a change after the check makes its evidence outdated, which is not passed', async () => {
  const task = await started('Changed after', [{ name: 'Write', type: 'command', settings: { command: 'echo one > a.txt' } }, { name: 'Check', type: 'check' }, { name: 'Touch', type: 'command', settings: { command: 'echo two > b.txt' } }, { name: 'Agree', type: 'human' }]);
  const shown = await kindOf(task.id, 'check');
  expect(shown?.state).toBe('outdated');
  expect((await evidenceOf(task.id)).records[0]?.stale).toBe(1);
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a review records its verdict and findings as evidence, counted as open', async () => {
  const task = await started(REVIEWED, [{ name: 'Write', type: 'command', settings: { command: 'echo hi > hello.txt' } }, { name: 'Check', type: 'check' }, { name: 'Look', type: 'review', agent: reviewer }, { name: 'Agree', type: 'human' }]);
  const review = await kindOf(task.id, 'review');
  expect(review).toMatchObject({ state: 'passed', open: 2, sources: ['review'] });
  const record = (await evidenceOf(task.id)).records.find((one) => one.kind === 'review');
  expect(record?.data.findings).toEqual(FINDINGS.map((one) => ({ line: null, ...one, state: 'open' })));
}, TEST_WITHIN_MS);

test('a worker answering the criteria records the goals of the task, and a task without a review step shows no review', async () => {
  const made = await dock.call('task.create', { project_id: projectId, title: GOALS, description: 'Write hello.txt.', agent_id: coder, criteria: ['hello.txt says hello'], start: true }, idShape);
  const task = await waiting(made.id);
  expect(task.evidence?.map((one) => [one.kind, one.state, one.open])).toEqual([['check', 'passed', null], ['goals', 'passed', 0]]);
  await dock.call('doubt.ask', { task_id: task.id, claim: 'hello.txt says hello' }, z.unknown());
  const goals = await kindOf(task.id, 'goals');
  expect(goals).toMatchObject({ state: 'passed', sources: ['doubter', 'worker'] });
}, TEST_WITHIN_MS);

test('a kind of evidence is data: a team adds one, it shows as missing until recorded, and a shipped one stays', async () => {
  const task = await started('Scanned', [{ name: 'Write', type: 'command', settings: { command: 'echo s > s.txt' } }, { name: 'Check', type: 'check' }, { name: 'Agree', type: 'human' }]);
  const kind = await dock.call('evidence.kind_save', { key: 'security', name: 'Security', applies: 'always' }, idShape);
  expect(await kindOf(task.id, 'security')).toMatchObject({ state: 'missing', open: null });
  await dock.call('evidence.record', { task_id: task.id, kind: 'security', status: 'failed', data: { secrets: 1 } }, z.unknown());
  expect(await kindOf(task.id, 'security')).toMatchObject({ state: 'failed', sources: ['person'] });
  await expect(dock.call('evidence.record', { task_id: task.id, kind: 'nonexistent', status: 'passed' }, z.unknown())).rejects.toThrow('400');
  const shipped = (await dock.call('evidence.kinds', {}, z.array(z.object({ id: z.string(), key: z.string() })))).find((one) => one.key === 'check');
  await expect(dock.call('evidence.kind_remove', { id: shipped?.id ?? '' }, z.unknown())).rejects.toThrow('409');
  await dock.call('evidence.kind_save', { id: kind.id, off: true }, z.unknown());
  expect(await kindOf(task.id, 'security')).toBeUndefined();
}, TEST_WITHIN_MS);

test('a kind shows only when the task route has the step that gives it', async () => {
  const task = await started('No check on the route', [{ name: 'Write', type: 'command', settings: { command: 'echo n > n.txt' } }, { name: 'Agree', type: 'human' }]);
  expect((await evidenceOf(task.id)).kinds.map((one) => one.kind)).not.toContain('check');
  expect(task.evidence?.map((one) => one.kind)).not.toContain('check');
}, TEST_WITHIN_MS);

test('a task DuckDock holds after a failing check still shows its evidence', async () => {
  const failing = (await dock.call('project.create', { repo_path: repository({ 'README.md': 'y\n' }), name: 'Failing check' }, idShape)).id;
  await dock.call('project.update', { id: failing, isolation: 'off', check_command: 'test -f never.txt' }, z.unknown());
  const pipeline = await dock.call('pipeline.save', { project_id: failing, name: 'Fails', purpose: 'Evidence.', steps: [{ name: 'Write', type: 'command', settings: { command: 'echo f > f.txt' } }, { name: 'Check', type: 'check' }, { name: 'Agree', type: 'human' }] }, idShape);
  const made = await dock.call('task.create', { project_id: failing, title: 'Held by a check', pipeline: pipeline.id, start: true }, idShape);
  const task = await waiting(made.id);
  expect(task.evidence?.map((one) => [one.kind, one.state])).toEqual([['check', 'failed']]);
}, TEST_WITHIN_MS);

const stageName = async (task: { id: string }) => {
  const state = await dock.get('/api/state', z.object({ tasks: z.array(z.object({ id: z.string(), stage_id: z.string().nullable(), pipeline_id: z.string().nullable() })), pipelines: z.array(z.object({ id: z.string(), stages: z.array(z.object({ id: z.string(), name: z.string() })) })) }));
  const now = state.tasks.find((one) => one.id === task.id);
  return state.pipelines.find((one) => one.id === now?.pipeline_id)?.stages.find((one) => one.id === now?.stage_id)?.name;
};
const branchOn = (name: string, checks: object[]) => started(name, [
  { name: 'Write', type: 'command', settings: { command: 'echo c > c.txt' } },
  { name: 'Check', type: 'check' },
  { name: 'Green', type: 'condition', settings: { checks: JSON.stringify(checks) }, next: { no: 'Not green' } },
  { name: 'Agree', type: 'human', next: { pass: 'done' } },
  { name: 'Not green', type: 'human' },
]);

test('a condition step reads evidence: its result, a missing kind and open items', async () => {
  const green = await branchOn('Branch on evidence', [{ left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' }, { left: '{{evidence.review.status}}', operator: 'equals', right: 'missing' }, { left: '{{evidence.check.open}}', operator: 'equals', right: '0' }]);
  expect(await stageName(green)).toBe('Agree');
  const red = await branchOn('Branch on missing', [{ left: '{{evidence.goals.status}}', operator: 'equals', right: 'passed' }]);
  expect(await stageName(red)).toBe('Not green');
  const none = await branchOn('Branch on no review', [{ left: '{{evidence.review.open}}', operator: 'equals', right: '0' }]);
  expect(await stageName(none)).toBe('Not green');
}, TEST_WITHIN_MS);

const gateShape = z.object({ id: z.string(), status: z.string(), report: z.string(), gate: z.object({ state: z.string(), blocks: z.boolean(), checks: z.array(z.object({ left: z.string(), value: z.string(), passed: z.boolean() })) }).optional() });
const gated = (name: string, criteria: object[], block: 'on' | 'off') => started(name, [
  { name: 'Write', type: 'command', settings: { command: 'echo g > g.txt' } },
  { name: 'Check', type: 'check' },
  { name: 'Agree', type: 'human', settings: { criteria: JSON.stringify(criteria), criteria_block: block } },
]);
const gateOfTask = async (id: string) => (await dock.get('/api/state', z.object({ tasks: z.array(gateShape) }))).tasks.find((one) => one.id === id);

test('a person step with criteria shows its gate: satisfied, or not applicable without criteria', async () => {
  const met = await gated('Gate met', [{ left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' }], 'on');
  expect((await gateOfTask(met.id))?.gate).toMatchObject({ state: 'satisfied', blocks: true, checks: [{ value: 'passed', passed: true }] });
  const plain = await started('No gate', [{ name: 'Write', type: 'command', settings: { command: 'echo p > p.txt' } }, { name: 'Check', type: 'check' }, { name: 'Agree', type: 'human' }]);
  expect((await gateOfTask(plain.id))?.gate?.state).toBe('not_applicable');
}, TEST_WITHIN_MS);

test('a blocking gate refuses acceptance until a person gives a reason, and the reason is recorded', async () => {
  const task = await gated('Gate unmet', [{ left: '{{evidence.review.status}}', operator: 'equals', right: 'passed' }], 'on');
  expect((await gateOfTask(task.id))?.gate).toMatchObject({ state: 'unsatisfied', checks: [{ value: 'missing', passed: false }] });
  await expect(dock.call('task.approve', { id: task.id }, z.unknown())).rejects.toThrow('409');
  await dock.call('task.approve', { id: task.id, override: 'The change is a typo fix' }, z.unknown());
  const done = await until(async () => { const now = await gateOfTask(task.id); return now?.status === 'done' ? now : undefined; }, WAIT_MS, 'the task to be done');
  expect(JSON.parse(done.report).decided?.override).toBe('The change is a typo fix');
}, TEST_WITHIN_MS);

test('a gate that only shows lets the task be accepted without a reason', async () => {
  const task = await gated('Gate shown', [{ left: '{{evidence.review.status}}', operator: 'equals', right: 'passed' }], 'off');
  await dock.call('task.approve', { id: task.id }, z.unknown());
  expect((await until(async () => { const now = await gateOfTask(task.id); return now?.status === 'done' ? now : undefined; }, WAIT_MS, 'the task to be done')).status).toBe('done');
}, TEST_WITHIN_MS);

const decisionShape = z.array(z.object({ kind: z.string(), decider_kind: z.string(), why: z.string(), page_id: z.string().nullable(), evidence: z.string() }));
const pageShape = z.object({ id: z.string(), kind: z.string(), title: z.string(), body: z.string(), origin: z.string(), confirmed: z.number(), parent_id: z.string().nullable() });
const pageOf = async (id: string) => (await dock.get(`/api/projects/${projectId}/memory`, z.array(pageShape))).find((one) => one.id === id);

test('every decision goes into the log with the evidence of the moment; one with a reason, or an override, also becomes a confirmed decision page', async () => {
  const plain = await started('Logged plainly', [{ name: 'Write', type: 'command', settings: { command: 'echo l > l.txt' } }, { name: 'Check', type: 'check' }, { name: 'Agree', type: 'human' }]);
  await dock.call('task.approve', { id: plain.id }, z.unknown());
  const [logged] = await dock.call('decision.log', { task_id: plain.id }, decisionShape);
  expect(logged).toMatchObject({ kind: 'accepted', decider_kind: 'person', why: '', page_id: null });
  expect(JSON.parse(logged?.evidence ?? '[]')).toEqual([expect.objectContaining({ kind: 'check', state: 'passed' })]);
  const reasoned = await started('Logged with a reason', [{ name: 'Write', type: 'command', settings: { command: 'echo r > r.txt' } }, { name: 'Check', type: 'check' }, { name: 'Agree', type: 'human' }]);
  await dock.call('task.approve', { id: reasoned.id, why: 'Keeps the greeting short' }, z.unknown());
  const [kept] = await dock.call('decision.log', { task_id: reasoned.id }, decisionShape);
  const page = await pageOf(kept?.page_id ?? '');
  expect(page).toMatchObject({ kind: 'decision', origin: 'person', confirmed: 1 });
  expect(page?.body).toContain('Keeps the greeting short');
  expect(page?.body).toContain('Check: passed');
}, TEST_WITHIN_MS);

test('a return is logged with its remark but makes no knowledge page', async () => {
  const task = await started('Returned once', [{ name: 'Write', type: 'command', settings: { command: 'echo b > b2.txt' } }, { name: 'Check', type: 'check' }, { name: 'Agree', type: 'human' }]);
  await dock.call('task.reject', { id: task.id, comment: 'Name the file better' }, z.unknown());
  const [logged] = await dock.call('decision.log', { task_id: task.id }, decisionShape);
  expect(logged).toMatchObject({ kind: 'returned', why: 'Name the file better', page_id: null });
}, TEST_WITHIN_MS);

test('a task without a pipeline is held by the project gate', async () => {
  const gatedProject = (await dock.call('project.create', { repo_path: repository({ 'README.md': 'z\n' }), name: 'Gated project' }, idShape)).id;
  await dock.call('project.update', { id: gatedProject, isolation: 'off', check_command: 'true', gate: { criteria: [{ left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' }, { left: '{{evidence.review.status}}', operator: 'equals', right: 'passed' }], combine: 'all', block: true } }, z.unknown());
  const made = await dock.call('task.create', { project_id: gatedProject, title: PLAIN_ROUTE, description: 'Write plain.txt.', agent_id: coder, start: true }, idShape);
  await waiting(made.id);
  expect((await gateOfTask(made.id))?.gate).toMatchObject({ state: 'unsatisfied', blocks: true, checks: [{ value: 'passed', passed: true }, { value: 'missing', passed: false }] });
  await expect(dock.call('task.approve', { id: made.id }, z.unknown())).rejects.toThrow('409');
}, TEST_WITHIN_MS);

const proposalShape = z.array(z.object({ kind: z.string(), title: z.string(), body: z.string(), status: z.string() }));

test.if(sandboxReady())('review findings settled in a later round are proposed as a gotcha page of the task', async () => {
  const task = await started(REVIEW_TWICE, [{ name: 'Write', type: 'work', agent: coder }, { name: 'Check', type: 'check' }, { name: 'Look', type: 'review', agent: reviewer }, { name: 'Agree', type: 'human' }]);
  const proposals = await dock.get(`/api/tasks/${task.id}/proposals`, proposalShape);
  expect(proposals).toEqual([expect.objectContaining({ kind: 'gotcha', status: 'open', title: 'Gotcha: Name the output file after what it holds' })]);
  expect(proposals[0]?.body).toContain('`r2.txt:1`');
}, TEST_WITHIN_MS);

test('a confirmed standard reaches the worker before it starts', async () => {
  await dock.call('memory.save', { project_id: projectId, kind: 'standard', title: 'Files end with a newline', body: 'Every text file ends with exactly one newline.' }, z.unknown());
  const made = await dock.call('task.create', { project_id: projectId, title: SERVED, description: 'Write served.txt.', agent_id: coder, start: true }, idShape);
  await waiting(made.id);
  const first = firstAsked.get(SERVED) ?? '';
  expect(first).toContain('Every text file ends with exactly one newline.');
}, TEST_WITHIN_MS);

const trustShape = z.array(z.object({ step: z.string(), on: z.boolean(), by: z.string(), can: z.boolean(), stats: z.record(z.string(), z.number()) }));
const statusOf = async (id: string) => (await dock.get('/api/state', z.object({ tasks: z.array(z.object({ id: z.string(), status: z.string() })) }))).tasks.find((one) => one.id === id)?.status;
const settled = (id: string) => until(async () => { const now = await statusOf(id); return now === 'done' || now === 'review' ? now : undefined; }, WAIT_MS, 'the task to settle');

async function trustedProject(name: string, riskPaths: object[] = []) {
  const id = (await dock.call('project.create', { repo_path: repository({ 'README.md': 't\n' }), name }, idShape)).id;
  await dock.call('project.update', { id, isolation: 'off', check_command: 'true', risk_paths: riskPaths }, z.unknown());
  return id;
}
async function startedIn(project: string, title: string, steps: object[]) {
  const pipeline = await dock.call('pipeline.save', { project_id: project, name: title, purpose: 'Trust.', steps }, idShape);
  return (await dock.call('task.create', { project_id: project, title, pipeline: pipeline.id, start: true }, idShape)).id;
}
const accepting = (file: string) => [{ name: 'Write', type: 'command', settings: { command: `mkdir -p $(dirname ${file}) && echo x > ${file}` } }, { name: 'Check', type: 'check' }, { name: 'Agree', type: 'human', settings: { criteria: JSON.stringify([{ left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' }]) }, next: { pass: 'done' } }];
const merging = (file: string) => [...accepting(file).slice(0, 2), { name: 'Agree', type: 'human', settings: { criteria: JSON.stringify([{ left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' }]) } }, { name: 'Merge', type: 'merge' }];

test('the trust ladder turns on in order, and turning a step off turns off the ones after it', async () => {
  const project = await trustedProject('Ladder order');
  await expect(dock.call('trust.set', { project_id: project, step: 'auto_accept', on: true }, z.unknown())).rejects.toThrow('409');
  for (const step of ['risk', 'block', 'auto_accept']) await dock.call('trust.set', { project_id: project, step, on: true }, z.unknown());
  await dock.call('trust.set', { project_id: project, step: 'block', on: false }, z.unknown());
  const state = await dock.call('trust.state', { project_id: project }, trustShape);
  expect(state.map((one) => [one.step, one.on, one.can])).toEqual([['risk', true, true], ['block', false, true], ['auto_accept', false, false], ['auto_merge', false, false]]);
}, TEST_WITHIN_MS);

test('risk is assessed when a task waits for a person, raised by a sensitive place', async () => {
  const project = await trustedProject('Risky places', [{ pattern: 'billing/**', level: 'high', why: 'Money moves here' }]);
  await dock.call('trust.set', { project_id: project, step: 'risk', on: true }, z.unknown());
  const safe = await startedIn(project, 'Touch the docs', accepting('docs/a.txt'));
  const risky = await startedIn(project, 'Touch billing', accepting('billing/pay.txt'));
  await settled(safe);
  await settled(risky);
  const riskOf = async (id: string) => until(async () => (await evidenceOf(id)).records.find((one) => one.kind === 'risk'), WAIT_MS, 'the risk evidence');
  expect((await riskOf(safe)).data).toMatchObject({ level: 'low' });
  expect(await riskOf(risky)).toMatchObject({ status: 'failed', data: expect.objectContaining({ level: 'high', touched: [expect.objectContaining({ path: 'billing/pay.txt', why: 'Money moves here' })] }) });
}, TEST_WITHIN_MS);

test('auto-accept takes a low-risk task that meets its criteria, as the rule, and the log says who turned it on', async () => {
  const project = await trustedProject('Auto accepted', [{ pattern: 'billing/**', level: 'high', why: '' }]);
  for (const step of ['risk', 'block', 'auto_accept']) await dock.call('trust.set', { project_id: project, step, on: true }, z.unknown());
  const low = await startedIn(project, 'Low and green', accepting('docs/b.txt'));
  const high = await startedIn(project, 'High and green', accepting('billing/b.txt'));
  expect(await until(async () => ((await statusOf(low)) === 'done' ? 'done' : undefined), WAIT_MS, 'the rule to accept')).toBe('done');
  const [logged] = await dock.call('decision.log', { task_id: low }, z.array(z.object({ kind: z.string(), decider_kind: z.string(), decider: z.string() })));
  expect(logged).toMatchObject({ kind: 'auto_accepted', decider_kind: 'rule' });
  expect(logged?.decider).toContain('Auto-accept');
  expect(await settled(high)).toBe('review');
}, TEST_WITHIN_MS);

test('auto-merge merges a low-risk task with a passed check; the ladder counts what would have passed', async () => {
  const project = await trustedProject('Auto merged');
  const before = await startedIn(project, 'Accepted by a person', merging('docs/c.txt'));
  await settled(before);
  await dock.call('trust.set', { project_id: project, step: 'risk', on: true }, z.unknown());
  await dock.call('evidence.assess_risk', { task_id: before }, z.unknown());
  await dock.call('task.approve', { id: before }, z.unknown());
  for (const step of ['block', 'auto_accept', 'auto_merge']) await dock.call('trust.set', { project_id: project, step, on: true }, z.unknown());
  const merged = await startedIn(project, 'Merged by the rule', merging('docs/d.txt'));
  expect(await until(async () => ((await statusOf(merged)) === 'done' ? 'done' : undefined), WAIT_MS, 'the rule to merge')).toBe('done');
  const state = await dock.call('trust.state', { project_id: project }, trustShape);
  expect(state.find((one) => one.step === 'auto_merge')?.stats).toMatchObject({ decided: 1, would: 1, by_rule: 1 });
}, TEST_WITHIN_MS);

test('with blocking on, a high-risk task is held even when its step criteria do not name risk', async () => {
  const project = await trustedProject('Blocked by risk', [{ pattern: 'billing/**', level: 'high', why: '' }]);
  for (const step of ['risk', 'block']) await dock.call('trust.set', { project_id: project, step, on: true }, z.unknown());
  const risky = await startedIn(project, 'Risky but green', accepting('billing/c.txt'));
  await settled(risky);
  const gate = await until(async () => { const now = (await gateOfTask(risky))?.gate; return now?.checks[1]?.value === 'failed' ? now : undefined; }, WAIT_MS, 'the risk to be assessed');
  expect(gate).toMatchObject({ state: 'unsatisfied', blocks: true, checks: [{ passed: true }, { left: '{{evidence.risk.status}}', value: 'failed', passed: false }] });
}, TEST_WITHIN_MS);
