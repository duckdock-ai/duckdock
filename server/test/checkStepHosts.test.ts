import './kit/core.js';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { connect } from 'node:net';
import '../src/flows/rules.js';
import { folderConfinement } from '../src/flows/confinement.js';
import { applyTemplate } from '../src/flows/permissionTemplates.js';
import { askAnswer } from '../src/flows/permissionCommands.js';
import { applyDefaultRules, seedRuleSets } from '../src/flows/ruleCommands.js';
import { tick } from '../src/flows/dispatcher.js';
import { startProxy } from '../src/agents/adapters/duckdock/proxy.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { run } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { createAgent, createConnection, createProject, createTask, getProject, getTask, lastEndedRun, listEvents, openAsksOfTask, runningTasks, setConnection, setTask, taskReport, unaskedAsks, updateProject, type Task } from '../src/db.js';
import type { PermissionTemplate } from '../src/shapes/permissionTemplates.shared.js';
import { repository } from './kit/git.js';
import { fakeModel, json } from './kit/model.js';
import { fakeServer } from './kit/server.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 30_000;
const REGISTRY = 'registry.npmjs.org';
const operator = { kind: 'operator' } as const;
const model = fakeModel([], json(200, { data: [{ id: 'fake', type: 'model' }] }));
const registry = fakeServer(() => new Response('{"name":"fake-package"}'));

beforeAll(() => { seedRuleSets(); });
afterAll(() => { model.stop(); registry.stop(); });

function projectUnder(preset: PermissionTemplate, prepare = '') {
  const repo = repository({ 'README.md': `${preset}\n` });
  const project = createProject({ name: `Steps under ${preset} ${prepare.length}`, repo_path: repo, base_branch: 'main', slots: 1 });
  updateProject(project.id, { isolation: 'on', prepare_command: prepare });
  applyDefaultRules(project.id);
  applyTemplate(project.id, preset, 'test');
  return { repo, project: getProject(project.id) ?? project };
}
function checkUnder(preset: PermissionTemplate) {
  const { repo, project } = projectUnder(preset);
  const task = createTask({ project_id: project.id, title: `A check under ${preset}` });
  const confinement = folderConfinement(project, repo, { id: task.id, branch: null });
  if (!confinement) throw new Error('an isolated project has a confinement');
  return { task, check: confinement.check };
}
const asked = (task: Task) => openAsksOfTask(task.id).map((ask) => [ask.kind, ask.subject]);

describe('the address verdict of DuckDock\'s own commands follows the project\'s permission mode', () => {
  test('under Auto a public registry is reached without a question and listed under Ran without asking', async () => {
    const { task, check } = checkUnder('auto');
    expect((await check(`${REGISTRY}:443`)).allow).toBe(true);
    expect(unaskedAsks().filter((ask) => ask.task_id === task.id).map((ask) => [ask.kind, ask.subject])).toEqual([['host', REGISTRY]]);
    expect(asked(task)).toEqual([]);
  });

  test('under Auto the private network stays refused, with no question', async () => {
    const { task, check } = checkUnder('auto');
    for (const host of ['10.0.0.5:443', '169.254.169.254:80', `localhost:${registry.port}`]) expect({ host, allow: (await check(host)).allow }).toEqual({ host, allow: false });
    expect(asked(task)).toEqual([]);
  });

  test.each(['ask', 'read'] as const)('under %s a registry not on the list becomes a question for the person', async (preset) => {
    const { task, check } = checkUnder(preset);
    expect((await check(`${REGISTRY}:443`)).allow).toBe(false);
    expect(asked(task)).toEqual([['host', REGISTRY]]);
  });
});

test('the proxy of a command names the hosts it refused', async () => {
  const proxy = await startProxy(async (host) => ({ allow: !host.startsWith(REGISTRY) }));
  const answer = await new Promise<string>((resolve) => {
    const socket = connect(Number(new URL(proxy.url).port), '127.0.0.1', () => socket.write(`CONNECT ${REGISTRY}:443 HTTP/1.1\r\nHost: ${REGISTRY}:443\r\n\r\n`));
    let said = '';
    socket.on('data', (chunk) => { said += chunk.toString(); });
    socket.on('close', () => resolve(said));
  });
  proxy.close();
  expect(answer).toStartWith('HTTP/1.1 403');
  expect(proxy.refused()).toEqual([REGISTRY]);
});

function taskPreparing(preset: PermissionTemplate, prepare: string) {
  const connection = createConnection({ name: `${preset} account`, runtime: 'duckdock', provider: 'custom', auth: 'endpoint', base_url: model.url, models: 'fake' });
  setConnection(connection.id, { ok: 1, checked: Date.now() });
  const agent = createAgent({ name: `${preset} worker`, runtime: 'duckdock', connection_id: connection.id, model: 'fake' });
  const { project } = projectUnder(preset, prepare);
  const task = createTask({ project_id: project.id, title: `Prepare under ${preset}`, agent_id: agent.id });
  setTask(task.id, { status: 'ready' });
  return task;
}
const settled = (task: Task) => until(async () => (lastEndedRun(task.id) && !runningTasks(task.project_id).length ? getTask(task.id) : undefined), TEST_WITHIN_MS, 'the run to end');
const feedOf = (task: Task) => listEvents(task.id).map((e) => e.text).join('\n');
const LONG_WAIT_S = 600;

describe.skipIf(!sandboxReady())('a preparation that reaches an address the mode does not open', () => {
  test('under Ask it stops at once, waits on a question naming the address, and runs again once it is allowed', async () => {
    const host = `localhost:${registry.port}`;
    const prepare = `curl -sf --noproxy '' -x "$HTTP_PROXY" http://127.0.0.1:${registry.port}/fake-package || { sleep ${LONG_WAIT_S}; exit 1; }`;
    const task = taskPreparing('ask', prepare);
    const started = Date.now();
    tick();
    const held = await until(async () => { const now = getTask(task.id); return now?.status === 'review' ? now : undefined; }, TEST_WITHIN_MS, 'the task to wait for the person');
    expect(Date.now() - started).toBeLessThan(TEST_WITHIN_MS);
    expect(asked(held)).toEqual([['host', host]]);
    expect(taskReport(held).held?.asks?.length).toBe(1);
    expect(taskReport(held).held?.text).toContain(host);
    expect(feedOf(held)).not.toContain('Fix the preparation command');
    const [ask] = openAsksOfTask(task.id);
    run(askAnswer, { id: ask?.id ?? '', choice: 'task' }, operator);
    tick();
    await until(async () => (feedOf(task).includes(m().prepared(prepare)) ? true : undefined), TEST_WITHIN_MS, 'the preparation to run again and pass');
    await settled(task);
  }, TEST_WITHIN_MS * 2);

  test('under Auto an address in the private network is refused and named, not blamed on the command', async () => {
    const host = `localhost:${registry.port}`;
    const task = taskPreparing('auto', `curl -sf --noproxy '' -x "$HTTP_PROXY" http://${host}/fake-package`);
    tick();
    const now = await settled(task);
    expect(openAsksOfTask(task.id)).toEqual([]);
    expect(taskReport(now).held?.text).toContain(host);
    expect(feedOf(now)).not.toContain('Fix the preparation command');
  }, TEST_WITHIN_MS);
});
