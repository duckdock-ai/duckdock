import './kit/core.js';
import { afterAll, beforeAll, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent, createConnection, deleteConnection, liftProblem, openSystemProblems, createProject, createTask, getConnection, getTask, lastEndedRun, listEvents, listProjects, openNoticesOf, openProblemWith, openSystemProblem, readyTasks, rulesOf, runningTasks, setConnection, setTask, tasksHeldBy, type Task } from '../src/db.js';
import { checkConnection } from '../src/agents/connections.js';
import { tick } from '../src/flows/dispatcher.js';
import { applyDefaultRules, seedRuleSets } from '../src/flows/ruleCommands.js';
import { fingerprintOf, problemProbe, runFailedOf } from '../src/flows/systemProblems.js';
import { problemResolve } from '../src/improve/problems.js';
import { run } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { ON_BY_DEFAULT } from '../src/shapes/ruleDefaults.shared.js';
import { anthropicError, fakeModel, json, type Reply } from './kit/model.js';
import { until } from './kit/wait.js';
import '../src/flows/rules.js';

const SETTLE_MS = 60_000;
const operator = { kind: 'operator' } as const;
const folders: string[] = [];
const PROXY_DOWN = anthropicError(400, 'invalid_request_error', 'the proxy at /srv/proxy/7f3a9c21e4 is down (request 123456)');
let reply: Reply = PROXY_DOWN;
const MODELS = { data: [{ id: 'fake', type: 'model' }] };
const model = fakeModel([], (request) => (new URL(request.url).pathname.endsWith('/models') ? json(200, MODELS)(request) : reply(request)));

beforeAll(() => { seedRuleSets(); });
const made: string[] = [];
afterAll(() => {
  for (const problem of openSystemProblems()) liftProblem(problem, 'test');
  for (const id of made) deleteConnection(id);
  model.stop();
  for (const one of folders) rmSync(one, { recursive: true, force: true });
});
beforeEach(async () => {
  for (const p of listProjects()) for (const t of [...readyTasks(p.id), ...runningTasks(p.id)]) setTask(t.id, { status: 'backlog', problem_id: null });
  await until(async () => (listProjects().every((p) => runningTasks(p.id).length === 0) ? true : undefined), SETTLE_MS, 'the runs to end');
});

function setup(name: string, slots = 5) {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-system-'));
  folders.push(folder);
  const connection = createConnection({ name: `${name} account`, runtime: 'duckdock', provider: 'custom', auth: 'endpoint', base_url: model.url, models: 'fake' });
  setConnection(connection.id, { ok: 1, checked: Date.now() });
  made.push(connection.id);
  const agent = createAgent({ name: `${name} worker`, runtime: 'duckdock', connection_id: connection.id, model: 'fake', read_only: 1 });
  const project = createProject({ name, repo_path: folder, base_branch: 'main', slots });
  applyDefaultRules(project.id);
  return { project, agent, connection };
}
function queue(projectId: string, agentId: string, title: string): Task {
  const task = createTask({ project_id: projectId, title, agent_id: agentId });
  return setTask(task.id, { status: 'ready' }) ?? task;
}
const now = (task: Task) => getTask(task.id);
const settled = (tasks: Task[], done: (task: Task) => boolean, what: string) => until(async () => (tasks.every((t) => { const one = now(t); return !!one && done(one); }) ? true : undefined), SETTLE_MS, what);
const feedOf = (task: Task) => listEvents(task.id).map((e) => e.text);

test('fingerprints ignore ids, numbers and worktree paths', () => {
  const one = fingerprintOf({ place: 'c1', failure: 'unknown', error: 'proxy at /home/a/.duckdock/work/t-1a2b3c4d5e/x is down, request 99812 id 3f1c2d9e-1111-2222-3333-444455556666' });
  const two = fingerprintOf({ place: 'c1', failure: 'unknown', error: 'proxy at /home/b/.duckdock/work/t-99ffee8877/y is down, request 12001 id 0a0b0c0d-1111-2222-3333-444455556666' });
  expect(one).toBe(two);
  expect(fingerprintOf({ place: 'c2', failure: 'unknown', error: 'proxy is down' })).not.toBe(fingerprintOf({ place: 'c1', failure: 'unknown', error: 'proxy is down' }));
});

test('rate limits stay with limited_until and open no problem', () => {
  expect(runFailedOf({ error: 'slow down', failure: 'rate_limit', connectionId: 'c1' })).toBeNull();
});

test('two failures at once open one row', () => {
  const { project } = setup('Rows');
  const first = openSystemProblem({ project_id: project.id, what: 'x', fingerprint: 'same-row', connection_id: null });
  const second = openSystemProblem({ project_id: project.id, what: 'x', fingerprint: 'same-row', connection_id: null });
  expect(second.problem.id).toBe(first.problem.id);
});

test('a new project gets the System problems rule, on by default', () => {
  const { project } = setup('Defaults');
  const rules = rulesOf(project.id);
  expect(rules.map((rule) => rule.command)).toContain('problem.hold_tasks');
  expect(rules.find((rule) => rule.command === 'problem.hold_tasks')?.turned_on_by).toBe(ON_BY_DEFAULT);
});

test('three tasks failing with one fingerprint in the window open one problem; the tasks keep their tries and are not taken from the queue', async () => {
  const { project, agent } = setup('Proxy down');
  const tasks = [1, 2, 3].map((n) => queue(project.id, agent.id, `Broken ${n}`));
  tick();
  await settled(tasks, (t) => t.problem_id !== null, 'the tasks to join one problem');
  const run = lastEndedRun(tasks[0]?.id ?? '');
  expect(run?.failure).toBe('unknown');
  expect(run?.error).toContain('proxy');
  expect(run?.fingerprint).toBeTruthy();
  const problem = openProblemWith(run?.fingerprint ?? '');
  expect(problem?.place).toBe('system');
  expect(tasksHeldBy(problem?.id ?? '').sort()).toEqual(tasks.map((t) => t.id).sort());
  expect(tasks.every((t) => now(t)?.status === 'ready')).toBe(true);
  expect(feedOf(tasks[2] as Task).some((text) => text === m().joinedSystemProblem(2))).toBe(true);
  tick();
  expect(tasks.every((t) => now(t)?.status === 'ready')).toBe(true);
});

test('a task failing with the same fingerprint while a problem is open joins it at once', async () => {
  const { project, agent } = setup('Still down');
  const first = [1, 2, 3].map((n) => queue(project.id, agent.id, `Down ${n}`));
  tick();
  await settled(first, (t) => t.problem_id !== null, 'the problem to open');
  const late = queue(project.id, agent.id, 'Down later');
  tick();
  await settled([late], (t) => t.problem_id !== null, 'the late task to join');
  expect(now(late)?.problem_id).toBe(now(first[0] as Task)?.problem_id ?? 'none');
  expect(now(late)?.status).toBe('ready');
});

test('probe lets exactly one task go, and It is fixed lets all of them go', async () => {
  const { project, agent } = setup('Probe');
  const tasks = [1, 2, 3].map((n) => queue(project.id, agent.id, `Probe ${n}`));
  tick();
  await settled(tasks, (t) => t.problem_id !== null, 'the problem to open');
  const problemId = now(tasks[0] as Task)?.problem_id ?? '';
  for (const t of tasks) setTask(t.id, { status: 'ready' });
  reply = json(200, {});
  run(problemProbe, { id: problemId }, operator);
  expect(tasksHeldBy(problemId).length).toBe(2);
  setTask(tasks.find((t) => !now(t)?.problem_id)?.id ?? '', { status: 'backlog' });
  run(problemResolve, { project_id: project.id, group: `system:${problemId}` }, operator);
  expect(tasksHeldBy(problemId).length).toBe(0);
  expect(tasks.filter((t) => now(t)?.problem_id).length).toBe(0);
  reply = PROXY_DOWN;
});

test('an account failure opens the problem on the first run, a refused connection joins it, and a passing check lifts it', async () => {
  reply = anthropicError(401, 'authentication_error', 'invalid x-api-key');
  const { project, agent, connection } = setup('Key revoked', 1);
  const first = queue(project.id, agent.id, 'Key one');
  tick();
  await settled([first], (t) => t.problem_id !== null, 'the account problem to open');
  expect(getConnection(connection.id)?.ok).toBe(0);
  expect(openNoticesOf(project.id).filter((notice) => notice.kind === 'problem').map((notice) => notice.title)).toEqual([m().problemNoticeTitle(m().systemProblemTitle(1))]);
  const refused = queue(project.id, agent.id, 'Key two');
  tick();
  await settled([refused], (t) => t.problem_id !== null, 'the refused task to join');
  expect(now(refused)?.status).toBe('ready');
  expect(now(refused)?.problem_id).toBe(now(first)?.problem_id ?? 'none');
  reply = json(200, { id: 'chat', object: 'chat.completion', created: 0, model: 'fake', choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
  for (const t of [first, refused]) setTask(t.id, { status: 'backlog' });
  expect((await checkConnection(connection.id)).ok).toBe(1);
  reply = PROXY_DOWN;
  expect(now(first)?.problem_id).toBeNull();
  expect(now(refused)?.problem_id).toBeNull();
  expect(feedOf(first).some((text) => text === m().systemProblemLifted(m().liftedByCheck))).toBe(true);
});
