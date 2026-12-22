import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { git, repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';
import { fakeServer } from './kit/server.js';

const TEST_WITHIN_MS = 30_000;
const WAIT_MS = 20_000;
const idShape = z.object({ id: z.string() });
const reportShape = z.object({ decided: z.object({ kind: z.string(), text: z.string() }).nullish(), held: z.object({ text: z.string(), question: z.boolean().optional() }).nullish() });
const taskShape = z.object({ id: z.string(), status: z.string(), decides: z.boolean().optional(), evidence: z.array(z.object({ kind: z.string(), state: z.string(), open: z.number().nullable() })).optional(), stage_id: z.string().nullable(), branch: z.string().nullable(), worktree: z.string().nullable(), report: z.string(), ahead: z.array(z.object({ kind: z.string() })).optional() });
const stateShape = z.object({ tasks: z.array(taskShape), agents: z.array(z.object({ name: z.string(), read_only: z.number(), browser: z.number() })), pipelines: z.array(z.unknown()) });
const chatShape = z.object({ messages: z.array(z.object({ role: z.string(), text: z.string() })) });
const askedShape = z.object({ messages: z.array(z.object({ role: z.string(), content: z.unknown() })) });

const sse = (event: string, data: object) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const opening = () => sse('message_start', { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 0 } } });
const closing = (reason: string) => [sse('message_delta', { type: 'message_delta', delta: { stop_reason: reason, stop_sequence: null }, usage: { output_tokens: 5 } }), sse('message_stop', { type: 'message_stop' })].join('');
const streamOf = (body: string) => new Response(body, { headers: { 'content-type': 'text/event-stream' } });
const said = (text: string) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('end_turn')].join(''));
const calls = (name: string, input: object) => streamOf([opening(), sse('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `call-${name}`, name, input: {} } }), sse('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } }), sse('content_block_stop', { type: 'content_block_stop', index: 0 }), closing('tool_use')].join(''));

const RESEARCH = 'Research where the readme lives';
const WRITE = 'Add a greeting file';
const NOTHING = 'Look and change nothing';
const ASKS = 'Greet in another language';
const IN_TEXT = 'Review the readme in words';
const NOT_MET = 'Check the readme against the rules';
const SAID_IN_TEXT = 'The readme is short and correct. Nothing to change.';
const OUT_OF_TURNS = 'Read everything there is';
const WHERE_STOPPED = 'Read README.md. Left: the rest of the files.';
const CLAIMS = 'Claim more than was done';
const WRITES_IN_TEXT = 'Write a note and say so in words';
const KEEPS_TO_TEXT = 'Write a long note and never report';
const REPORTED_WHEN_ASKED = 'Wrote note.txt.';
const LONG_WORDS = 'abcdefghij '.repeat(200).trim();
const ASKED_TO_REPORT = 'You stopped without a report';
const report = (summary: string) => calls('report_result', { summary });
const SCRIPTS: Record<string, ((n: number, askedToReport: boolean) => Response)> = {
  [WRITES_IN_TEXT]: (n, askedToReport) => (n === 0 ? calls('Write', { file_path: 'note.txt', content: 'note\n' }) : n === 1 && askedToReport ? report(REPORTED_WHEN_ASKED) : n === 1 ? said('I wrote note.txt.') : said('Done.')),
  [KEEPS_TO_TEXT]: (n) => (n === 0 ? calls('Write', { file_path: 'long.txt', content: 'long\n' }) : said(LONG_WORDS)),
  [RESEARCH]: (n) => (n === 0 ? report('The readme is at the root.') : said('Done.')),
  [WRITE]: (n) => (n === 0 ? calls('Write', { file_path: 'greeting.txt', content: 'hello\n' }) : n === 1 ? report('Added greeting.txt.') : said('Done.')),
  [NOTHING]: (n) => (n === 0 ? report('Nothing needed a change.') : said('Done.')),
  [IN_TEXT]: () => said(SAID_IN_TEXT),
  [OUT_OF_TURNS]: (n) => (n === 0 ? calls('Read', { file_path: 'README.md' }) : said(WHERE_STOPPED)),
  [CLAIMS]: (n) => [
    () => calls('Write', { file_path: 'claimed.txt', content: 'yes\n' }),
    () => calls('Bash', { command: 'git status --short' }),
    () => calls('report_result', { summary: 'Wrote two files and proposed a task.', created_tasks: ['no-such-task'], changed_files: ['claimed.txt', 'ghost.txt'], checks: [{ command: 'git status', passed: true }, { command: 'git diff', passed: true }] }),
  ][n]?.() ?? said('Done.'),
  [NOT_MET]: (n) => (n === 0 ? calls('report_result', { summary: 'The readme has no install steps.', criteria: [{ text: 'The readme has install steps', met: false, evidence: 'README.md has one line' }] }) : said('Done.')),
  [ASKS]: (n) => (n === 0 ? calls('ask_operator', { question: 'Which language?' }) : n === 1 ? said('I wait for the answer.') : n === 2 ? report('Greets in Spanish.') : said('Done.')),
};
const answered = (messages: z.infer<typeof askedShape>['messages']) => messages.filter((one) => one.role === 'user' && JSON.stringify(one.content).includes('tool_result')).length;
const asked = new Map<string, number>();
const model = fakeServer(async (req) => {
    if (new URL(req.url).pathname !== '/v1/messages') return new Response('not found', { status: 404 });
    const { messages } = askedShape.parse(await req.json());
    const whole = JSON.stringify(messages[0]?.content ?? '');
    const first = whole.slice(Math.max(0, whole.indexOf(String.raw`\n\n---\n\n`)));
    const title = Object.keys(SCRIPTS).find((one) => first.includes(one));
    const script = title ? SCRIPTS[title] : undefined;
    if (title) asked.set(title, (asked.get(title) ?? 0) + 1);
    return script ? script(answered(messages), JSON.stringify(messages).includes(ASKED_TO_REPORT)) : said('Done.');
  }
);

let dock: App;
let repo: string;
let projectId: string;
let coder: string;
let researcher: string;
let brief: string;

beforeAll(async () => {
  dock = await startApp();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Single agents' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Fake model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${model.port}`, models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection]);
  db.close();
  coder = (await dock.call('agent.create', { name: 'Fake coder', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
  brief = (await dock.call('agent.create', { name: 'Fake brief coder', runtime: 'duckdock', connection_id: connection, model: 'fake', max_turns: 1 }, idShape)).id;
  researcher = (await dock.call('agent.create', { name: 'Fake researcher', read_only: true, runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(); rmSync(repo, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const waiting = (id: string) => until(async () => { const task = await taskOf(id); return task?.status === 'review' ? task : undefined; }, WAIT_MS, 'the task to wait for the person');
const finished = (id: string) => until(async () => { const task = await taskOf(id); return task?.status === 'done' ? task : undefined; }, WAIT_MS, 'the task to be done');
const decidedOf = (task: { report: string }) => reportShape.parse(JSON.parse(task.report));
const taskBranches = () => git(repo, 'branch', '--list', 'duckdock/*');
const chatLines = async () => (await dock.get(`/api/projects/${projectId}/chat`, chatShape)).messages.filter((one) => one.role === 'system').map((one) => one.text);
const threadLines = async (id: string) => (await dock.call('task.thread', { id }, chatShape)).messages.filter((one) => one.role === 'system').map((one) => one.text);

test('a first run brings three worker agents and no pipeline, and a new project has no default pipeline', async () => {
  const state = await dock.get('/api/state', stateShape);
  const seeded = state.agents.filter((a) => ['Coder', 'Reviewer', 'Researcher'].includes(a.name));
  expect(seeded.map((a) => [a.name, a.read_only, a.browser])).toEqual([['Coder', 0, 1], ['Reviewer', 1, 0], ['Researcher', 1, 0]]);
  expect(state.pipelines).toEqual([]);
  const projects = await dock.get('/api/state', z.object({ projects: z.array(z.object({ id: z.string(), pipeline_id: z.string().nullable() })) }));
  expect(projects.projects.find((p) => p.id === projectId)?.pipeline_id).toBeNull();
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a read-only agent works without a branch and its result is accepted with nothing to merge', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: RESEARCH, description: 'Where is the readme?', agent_id: researcher, start: true }, idShape);
  const waits = await waiting(task.id);
  expect(waits.branch).toBeNull();
  expect(waits.worktree).toBeNull();
  expect(waits.ahead).toEqual([]);
  expect(taskBranches()).toBe('');
  await dock.call('task.approve', { id: task.id }, z.unknown());
  const done = await finished(task.id);
  expect(decidedOf(done).decided?.text).toContain('Nothing to merge');
  expect(taskBranches()).toBe('');
  expect(git(repo, 'log', '--oneline', 'main')).not.toContain('Merge');
  expect(await threadLines(task.id)).toContainEqual(expect.stringContaining(`Accepted: "${RESEARCH}"`));
  expect(await chatLines()).not.toContainEqual(expect.stringContaining(`Accepted: "${RESEARCH}"`));
}, TEST_WITHIN_MS);

test('a coder that changes nothing leaves no copy and no branch, and its result is accepted plainly', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: NOTHING, description: 'Only look.', agent_id: coder, start: true }, idShape);
  const waits = await waiting(task.id);
  expect(decidedOf(waits).held?.text).toBe('No changes to the code. Read the result and accept it.');
  expect(waits.branch).toBeNull();
  expect(waits.ahead).toEqual([]);
  expect(taskBranches()).toBe('');
  await dock.call('task.approve', { id: task.id }, z.unknown());
  expect(decidedOf(await finished(task.id)).decided?.text).toContain('Nothing to merge');
}, TEST_WITHIN_MS);

test('a coder with changes waits for Apply changes, and applying merges them into the base branch', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: WRITE, description: 'Write greeting.txt.', agent_id: coder, start: true }, idShape);
  const waits = await waiting(task.id);
  expect(waits.branch).toStartWith('duckdock/');
  expect(waits.ahead?.map((s) => s.kind)).toEqual(['merge']);
  await dock.call('task.approve', { id: task.id }, z.unknown());
  const done = await finished(task.id);
  await until(async () => (decidedOf((await taskOf(task.id)) ?? done).decided?.text.startsWith('Changes applied') ? true : undefined), WAIT_MS, 'the merge to be told');
  expect(git(repo, 'show', 'main:greeting.txt')).toBe('hello');
  expect(await threadLines(task.id)).toContainEqual(expect.stringContaining('Changes applied to main (1 file)'));
  expect(await chatLines()).not.toContainEqual(expect.stringContaining('Changes applied to main (1 file)'));
}, TEST_WITHIN_MS);

test('returning a task with a note tells which agent got it back', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: `${NOTHING} again`, description: 'Only look.', agent_id: coder, start: true }, idShape);
  await waiting(task.id);
  await dock.call('task.reject', { id: task.id, comment: 'Look closer.' }, z.unknown());
  const back = await taskOf(task.id);
  expect(back && decidedOf(back).decided?.text).toBe('Returned to Fake coder with your note: "Look closer.".');
}, TEST_WITHIN_MS);

test('a question of the agent is answered, not accepted or returned, and the answer is not written as a rework', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: ASKS, description: 'Ask which language first.', agent_id: coder, start: true }, idShape);
  const asks = await waiting(task.id);
  expect(asks.decides).toBe(false);
  expect(asks.stage_id).not.toBeNull();
  const refused = (command: string, input: Record<string, unknown>) => dock.call(command, input, z.unknown()).then(() => '', (e: unknown) => String(e));
  expect(await refused('task.approve', { id: task.id })).toContain('does not wait for your decision');
  expect(await refused('task.reject', { id: task.id, comment: 'Spanish.' })).toContain('does not wait for your decision');
  expect((await taskOf(task.id))?.status).toBe('review');
  await dock.call('task.message', { id: task.id, text: 'Spanish.' }, z.unknown());
  const events = await dock.get(`/api/tasks/${task.id}/events`, z.array(z.object({ kind: z.string(), text: z.string() })));
  expect(events.some((e) => e.kind === 'user' && e.text === 'Spanish.')).toBe(true);
  expect(events.some((e) => e.text.includes('rework'))).toBe(false);
  const decides = await until(async () => { const now = await taskOf(task.id); return now?.status === 'review' && now.decides ? now : undefined; }, WAIT_MS, 'the answered task to wait for a decision');
  expect(decidedOf(decides).held?.question).toBeFalsy();
}, TEST_WITHIN_MS);

test.if(sandboxReady())('an agent that ends with a message but no report is taken at its word, without a second run', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: IN_TEXT, description: 'Say what you think of the readme.', agent_id: researcher, start: true }, idShape);
  await waiting(task.id);
  const now = await taskOf(task.id);
  const work = z.object({ work: z.object({ summary: z.string() }).nullish() }).parse(JSON.parse(now?.report ?? '{}')).work;
  expect(work?.summary).toBe(SAID_IN_TEXT);
  expect(asked.get(IN_TEXT)).toBe(1);
  const events = await dock.get(`/api/tasks/${task.id}/events`, z.array(z.object({ kind: z.string(), text: z.string() })));
  expect(events.some((e) => e.text.includes('reported in text'))).toBe(true);
}, TEST_WITHIN_MS);

const workOf = (task: { report: string } | undefined) => z.object({ work: z.object({ summary: z.string(), unreported: z.boolean().optional() }).nullish() }).parse(JSON.parse(task?.report ?? '{}')).work;
const eventTexts = async (id: string) => (await dock.get(`/api/tasks/${id}/events`, z.array(z.object({ kind: z.string(), text: z.string() })))).map((e) => e.text);

test('a coder that changes files and ends with a message is asked once for report_result, and its report is the account', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: WRITES_IN_TEXT, description: 'Write note.txt.', agent_id: coder, start: true }, idShape);
  const waits = await waiting(task.id);
  expect(workOf(waits)).toEqual({ summary: REPORTED_WHEN_ASKED });
  const texts = await eventTexts(task.id);
  expect(texts).toContain('The worker stopped without a report: DuckDock asked it to report.');
  expect(texts.some((text) => text.includes('reported in text'))).toBe(false);
}, TEST_WITHIN_MS);

test('a coder that still answers only in words after the request is taken at its word, cut at a whole word', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: KEEPS_TO_TEXT, description: 'Write long.txt.', agent_id: coder, start: true }, idShape);
  const work = workOf(await waiting(task.id));
  expect(work?.unreported).toBe(true);
  const kept = work?.summary.replace(/…$/, '') ?? '';
  expect(work?.summary.endsWith('…')).toBe(true);
  expect(LONG_WORDS.startsWith(kept)).toBe(true);
  expect(LONG_WORDS.charAt(kept.length)).toBe(' ');
  const texts = await eventTexts(task.id);
  expect(texts).toContain('The worker stopped without a report: DuckDock asked it to report.');
  expect(texts.some((text) => text.includes('reported in text'))).toBe(true);
}, TEST_WITHIN_MS);

test.if(sandboxReady())('a read-only agent that finds a criterion not met hands its verdict to the person, not back to itself', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: NOT_MET, description: 'Does the readme have install steps?', agent_id: researcher, criteria: ['The readme has install steps'], start: true }, idShape);
  await waiting(task.id);
  expect(asked.get(NOT_MET)).toBe(2);
  const events = await dock.get(`/api/tasks/${task.id}/events`, z.array(z.object({ kind: z.string(), text: z.string() })));
  expect(events.some((e) => e.text.includes('sent them back to it once'))).toBe(false);
}, TEST_WITHIN_MS);

test('a coder out of turns is asked once where it stopped, and its words are in what the task waits on', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: OUT_OF_TURNS, description: 'Read the files.', agent_id: brief, start: true }, idShape);
  const waits = await waiting(task.id);
  expect(decidedOf(waits).held?.text).toContain(WHERE_STOPPED);
  expect(asked.get(OUT_OF_TURNS)).toBe(2);
}, TEST_WITHIN_MS);

test('what a report names as created, changed or run is checked against the diff and the tool calls, and what is not there is shown, not hidden', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: CLAIMS, description: 'Write claimed.txt.', agent_id: coder, start: true }, idShape);
  const waits = await waiting(task.id);
  expect(waits.evidence?.find((one) => one.kind === 'links')).toEqual({ kind: 'links', state: 'failed', open: 3 });
  const events = await dock.get(`/api/tasks/${task.id}/events`, z.array(z.object({ kind: z.string(), text: z.string() })));
  const flagged = events.find((e) => e.text.startsWith('The report names what is not there'))?.text ?? '';
  expect(flagged).toContain('no-such-task');
  expect(flagged).toContain('ghost.txt');
  expect(flagged).not.toContain('claimed.txt');
  expect(flagged).toContain('git diff');
  expect(flagged).not.toContain('git status');
}, TEST_WITHIN_MS);
