import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf, heldForAsks, isolationFor, readsOnly } from '../src/flows/agentLimits.js';
import { m } from '../src/platform/i18n.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { run } from '../src/platform/command.js';
import { NETWORK_ASK } from '../src/agents/adapters/types.js';
import { permissionList, permissionPresets, permissionTemplateApply } from '../src/flows/permissionCommands.js';
import { applyTemplate } from '../src/flows/permissionTemplates.js';
import { browserFor } from '../src/flows/browser.js';
import { privateReach, startProxy } from '../src/agents/adapters/duckdock/proxy.js';
import { webFetchTool } from '../src/agents/adapters/duckdock/webFetch.js';
import { createPermissionRule, createProject, createTask, getProject, openAsksOfTask, updateProject, type Stage, type Task } from '../src/db.js';
import { runSpend } from '../src/agents/runSpend.js';
import { toolCacheEnv } from '../src/flows/policy.js';
import { DUCKDOCK_HOME } from '../src/platform/home.js';
import type { PermissionTemplate } from '../src/shapes/permissionTemplates.shared.js';
import { fakeServer } from './kit/server.js';
import { scratch } from './kit/temp.js';

const root = scratch('auto');
const copy = join(root, 'copy');
mkdirSync(copy);
afterAll(() => rmSync(root, { recursive: true, force: true }));
const operator = { kind: 'operator' } as const;
const BROWSER_PORT = 4999;
const UNLISTED_PORT = 6553;
const stage: Stage = { id: 's1', name: 'Researcher', agent_id: '', kind: 'work' };

function projectWith(template: PermissionTemplate) {
  const project = createProject({ name: `P ${template}`, repo_path: copy, base_branch: 'main', slots: 1 });
  updateProject(project.id, { isolation: 'on' });
  applyTemplate(project.id, template, 'test');
  return getProject(project.id) ?? project;
}
function runOf(task: Task, guardOnly = false): AgentRun {
  const project = getProject(task.project_id);
  if (!project) throw new Error('no project');
  const at = { project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0, guardOnly };
}
const taskIn = (template: PermissionTemplate, title = 'Research') => createTask({ project_id: projectWith(template).id, title });
const call = (task: Task, tool: string, input: Record<string, unknown>) => guardOf(runOf(task))(tool, input, true);
const bash = (task: Task, command: string) => call(task, 'Bash', { command });
function boxOf(task: Task) {
  const isolation = isolationFor(runOf(task), join(root, 'data'), []).isolation;
  if (!isolation) throw new Error('an auto run must be isolated');
  return isolation;
}

test('in auto a research run reads pages and searches the web without a question, and each one is written down with where it went', async () => {
  const task = taskIn('auto');
  expect(await call(task, 'WebFetch', { url: 'https://docs.example.com/api/retries?lang=en', prompt: 'Summarise' })).toMatchObject({ allow: true });
  expect(await call(task, 'WebSearch', { query: 'idempotent payment retries' })).toMatchObject({ allow: true });
  expect(openAsksOfTask(task.id)).toEqual([]);
  const unasked = run(permissionList, { project_id: task.project_id }, operator).unasked.filter((one) => one.task_id === task.id);
  expect(unasked.map((one) => [one.kind, one.subject, one.seen])).toEqual(expect.arrayContaining([
    ['page', 'docs.example.com', { url: 'https://docs.example.com/api/retries?lang=en' }],
    ['search', 'idempotent payment retries', { query: 'idempotent payment retries' }],
  ]));
  expect(unasked.every((one) => one.status === 'unasked' && !!one.rule_id && !!one.reason.text)).toBe(true);
});

test('in auto the shell reaches a public host that is not listed without a question, and the host is written down', async () => {
  const task = taskIn('auto');
  expect(await call(task, NETWORK_ASK, { host: 'example.com', port: 443 })).toMatchObject({ allow: true });
  expect(openAsksOfTask(task.id)).toEqual([]);
  const unasked = run(permissionList, { project_id: task.project_id }, operator).unasked.filter((one) => one.task_id === task.id);
  expect(unasked.map((one) => [one.kind, one.subject])).toEqual([['host', 'example.com']]);
});

test('in auto a push is never let through', async () => {
  expect(await bash(taskIn('auto'), 'git push origin HEAD')).toMatchObject({ allow: false });
  expect(await bash(taskIn('auto'), 'git push --force origin main')).toMatchObject({ allow: false });
});

test('in auto the shell runs boxed: it writes only into its working copy, its own temporary folder and its project\'s tool caches, and the home folder stays closed', () => {
  const scratch = join(root, 'data');
  const caches = dirname(toolCacheEnv(DUCKDOCK_HOME, copy).BUN_INSTALL_CACHE_DIR ?? '');
  const isolation = boxOf(taskIn('auto'));
  expect(isolation.write.every((place) => place === copy || place === scratch || place === caches)).toBe(true);
  expect(isolation.shut?.folders).toEqual(expect.arrayContaining([homedir()]));
});

test('in auto reading a secret or writing outside the working copy with the file tools is never let through', async () => {
  const task = taskIn('auto');
  const boxed = guardOf(runOf(task), boxOf(task));
  expect(await boxed('Read', { file_path: join(homedir(), '.ssh', 'id_ed25519') }, true)).toMatchObject({ allow: false });
  expect(await boxed('Write', { file_path: join(root, 'outside.md'), content: 'x' }, true)).toMatchObject({ allow: false });
});

test('in auto publishing still asks', async () => {
  const task = taskIn('auto');
  expect(await bash(task, 'npm publish')).toMatchObject({ allow: false });
  expect(openAsksOfTask(task.id)[0]?.subject).toBe('npm publish');
});

test('in ask a page of a site that is not listed asks, and nothing ran without asking', async () => {
  const task = taskIn('ask');
  expect(await call(task, 'WebFetch', { url: 'https://docs.example.com/x', prompt: 'Read' })).toMatchObject({ allow: false });
  expect(openAsksOfTask(task.id).map((one) => [one.kind, one.subject])).toEqual([['page', 'docs.example.com']]);
  expect(run(permissionList, { project_id: task.project_id }, operator).unasked.filter((one) => one.task_id === task.id)).toEqual([]);
});

test('read only closes every change but keeps reading the web', async () => {
  const task = taskIn('read');
  expect(readsOnly(runOf(task))).toBe(true);
  expect(await call(task, 'Write', { file_path: join(copy, 'notes.md'), content: 'x' })).toMatchObject({ allow: false });
  expect(await call(task, 'WebFetch', { url: 'https://docs.example.com/x', prompt: 'Read' })).toMatchObject({ allow: true });
  expect(readsOnly(runOf(taskIn('auto')))).toBe(false);
});

test('a task set to auto in an ask project reads pages without asking, and only that task', async () => {
  const project = projectWith('ask');
  const auto = createTask({ project_id: project.id, title: 'Auto one' });
  const other = createTask({ project_id: project.id, title: 'Asks' });
  run(permissionTemplateApply, { project_id: project.id, task_id: auto.id, template: 'auto' }, operator);
  expect(run(permissionPresets, { project_id: project.id, task_id: auto.id }, operator)).toEqual({ project: 'ask', agent: '', task: 'auto' });
  expect(await call(auto, 'WebFetch', { url: 'https://docs.example.com/x', prompt: 'Read' })).toMatchObject({ allow: true });
  expect(await call(other, 'WebFetch', { url: 'https://docs.example.com/x', prompt: 'Read' })).toMatchObject({ allow: false });
  expect(await bash(auto, 'git push origin HEAD')).toMatchObject({ allow: false });
  run(permissionTemplateApply, { project_id: project.id, task_id: auto.id, template: '' }, operator);
  expect(run(permissionPresets, { project_id: project.id, task_id: auto.id }, operator).task).toBe('');
});

test('in auto the browser, the page tool and the shell all reach a new public site without asking', async () => {
  const task = taskIn('auto');
  expect(await call(task, 'mcp__playwright__browser_navigate', { url: 'https://new.example.org/docs' })).toMatchObject({ allow: true });
  expect(await call(task, 'WebFetch', { url: 'https://new.example.org/docs', prompt: 'Read' })).toMatchObject({ allow: true });
  expect(await call(task, NETWORK_ASK, { host: 'new.example.org', port: 443 })).toMatchObject({ allow: true });
  expect(openAsksOfTask(task.id)).toEqual([]);
  const auto = await browserFor(runOf(task), BROWSER_PORT, guardOf(runOf(task)));
  expect(auto?.args).toContain('--proxy-server');
  expect(auto?.args).not.toContain('--allowed-origins');
  const asking = taskIn('ask');
  expect((await browserFor(runOf(asking), BROWSER_PORT, guardOf(runOf(asking))))?.args).toContain('--allowed-origins');
});

test('in auto a run without a system sandbox reaches a new public site without asking, and the private network stays closed', async () => {
  const task = taskIn('auto');
  const guard = guardOf(runOf(task, true));
  expect(await guard('WebFetch', { url: 'https://unboxed.example.org/docs', prompt: 'Read' }, true)).toMatchObject({ allow: true });
  expect(await guard('mcp__playwright__browser_navigate', { url: 'https://unboxed.example.org/' }, true)).toMatchObject({ allow: true });
  expect(await guard(NETWORK_ASK, { host: 'unboxed.example.org', port: 443 }, true)).toMatchObject({ allow: true });
  expect(await guard(NETWORK_ASK, { host: '10.0.0.5', port: 80 }, true)).toMatchObject({ allow: false });
  expect(openAsksOfTask(task.id)).toEqual([]);
});

test('in auto the private network stays closed to pages: this machine on an unlisted port, private ranges and .local names ask, and a public page goes through', async () => {
  const task = taskIn('auto');
  expect(await call(task, 'WebFetch', { url: `http://127.0.0.1:${UNLISTED_PORT}/admin`, prompt: 'Read' })).toMatchObject({ allow: false });
  expect(await call(task, 'mcp__playwright__browser_navigate', { url: 'http://10.0.0.5/' })).toMatchObject({ allow: false });
  expect(await call(task, 'WebFetch', { url: 'http://printer.local/status', prompt: 'Read' })).toMatchObject({ allow: false });
  expect(await call(task, 'WebFetch', { url: 'http://localhost/status', prompt: 'Read' })).toMatchObject({ allow: false });
  expect(openAsksOfTask(task.id).map((one) => one.kind)).not.toContain('page');
  expect(await call(task, 'WebFetch', { url: 'https://public.example.org/', prompt: 'Read' })).toMatchObject({ allow: true });
  const reach = privateReach(guardOf(runOf(taskIn('auto'))));
  expect(await reach('192.168.1.10:80')).toMatchObject({ allow: false });
  expect(await reach('public.example.org:443')).toMatchObject({ allow: true });
});

test('a page whose name resolves into the private network is judged by the address it reaches: auto refuses it, ask asks about the address', async () => {
  const auto = taskIn('auto');
  const page = { url: `http://admin.localhost:${UNLISTED_PORT}/admin`, prompt: 'Read' };
  expect(await call(auto, 'WebFetch', page)).toMatchObject({ allow: false });
  expect(await guardOf(runOf(auto, true))('WebFetch', page, true)).toMatchObject({ allow: false });
  expect(openAsksOfTask(auto.id)).toEqual([]);
  const asking = taskIn('ask');
  createPermissionRule({ kind: 'page', pattern: '*', match: '', effect: 'allow', place: 'any', scope: 'project', scope_id: asking.project_id, origin: 'set', template: '', category: '', risk: '', remember: 1, once: 0, note: '', by: 'test', ask_id: null });
  expect(await call(asking, 'WebFetch', page)).toMatchObject({ allow: false });
  expect(openAsksOfTask(asking.id).map((one) => [one.kind, one.subject])).toEqual([['host', `localhost:${UNLISTED_PORT}`]]);
});

test('where pages read freely but the shell asks about an address, the task says it came from the shell and that pages do not ask', async () => {
  const task = taskIn('ask');
  createPermissionRule({ kind: 'page', pattern: '*', match: '', effect: 'allow', place: 'any', scope: 'project', scope_id: task.project_id, origin: 'set', template: '', category: '', risk: '', remember: 1, once: 0, note: '', by: 'test', ask_id: null });
  const agentRun = runOf(task);
  const guard = guardOf(agentRun);
  agentRun.outcome.lastShell = 'curl -s https://developer.mozilla.org/en-US/';
  await guard(NETWORK_ASK, { host: 'developer.mozilla.org', port: 443 }, true);
  expect(heldForAsks(agentRun.outcome)?.text).toBe(m().ask.held([], [m().ask.shellLine('developer.mozilla.org', 'curl', true)]));
  expect(m().ask.shellLine('developer.mozilla.org', 'curl', true)).toBe('The agent wants to connect to developer.mozilla.org from the shell (curl). Pages and searches don\'t ask; shell connections do.');
});

test('a page name that resolves public at the check and private at the fetch is refused: the address checked is the address used', async () => {
  const inside = fakeServer(() => new Response('the secret of this machine'));
  const answers = [[{ address: '93.184.215.14' }], [{ address: '127.0.0.1' }]];
  const asked: string[] = [];
  const guard = async (tool: string, input: Record<string, unknown>) => { asked.push(`${tool} ${String(input.host)}`); return { allow: false, reason: 'not listed' }; };
  const resolve = async () => answers.shift() ?? [];
  const proxy = await startProxy(privateReach(guard), undefined, { privates: true, resolve });
  const read = webFetchTool(proxy.url);
  const signal = new AbortController().signal;
  expect((await resolve()).map((one) => one.address)).toEqual(['93.184.215.14']);
  const second = await read.run({ url: `http://rebind.example.org:${inside.port}/` }, signal);
  expect(second.text).not.toContain('the secret of this machine');
  expect(second.isError).toBe(true);
  expect(asked).toEqual([`${NETWORK_ASK} localhost:${inside.port}`]);
  proxy.close();
  void inside.stop();
});
