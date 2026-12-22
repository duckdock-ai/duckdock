import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { actionExampleProblem, unexampled } from '../src/services/exampleCheck.js';
import { CORE_PRODUCTS, CORE_SERVICES } from '../src/plugins/core/coreServices.js';
import { addProduct, productProblem, signInOf, specProblem } from '../src/services/serviceRegistry.js';
import { freshAmong, withEvent } from '../src/flows/eventNews.js';
import { actionRequest } from '../src/services/actionRequest.js';
import { ACTION_INPUT, eventRows, filledPath, optionsFrom, refOf, runSince } from '../src/services/services.shared.js';

const SERVICES = CORE_SERVICES;
const actionsOf = (id: string) => SERVICES.find((one) => one.id === id)?.actions ?? [];
const listOf = (id: string, list: string) => SERVICES.find((one) => one.id === id)?.lists?.find((one) => one.id === list);
import { stepValue, storedFields } from '../src/flows/stepField.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 60_000;
const made = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), status: z.string() });
const stateShape = z.object({
  tasks: z.array(taskShape),
  pipelines: z.array(z.object({ id: z.string(), stages: z.array(z.object({ kind: z.string(), settings: z.record(z.string(), z.string()).optional() })) })),
});
const sentBody = z.object({ body: z.string() });

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Actions' }, made)).id;
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

const actionOf = (service: string, id: string) => {
  const action = actionsOf(service).find((one) => one.id === id);
  if (!action) throw new Error(`no action ${service}.${id}`);
  return action;
};

test('an action turns its fields into a request the service can read', () => {
  const said = 'Done: "promo codes"\nsecond line';
  const comment = actionRequest(actionOf('github', 'comment'), { repo: 'owner/name', number: '42', text: said });
  expect(comment.path).toBe('/repos/owner/name/issues/42/comments');
  expect(sentBody.parse(JSON.parse(comment.body ?? '')).body).toBe(said);
  const run = actionRequest(actionOf('gitlab', 'pipeline'), { project: 'group/name', ref: 'release/1.2' });
  expect(run.path).toBe('/api/v4/projects/group%2Fname/pipeline?ref=release%2F1.2');
  expect(run.body).toBeUndefined();
});

const listed = (service: string, id: string) => {
  const list = listOf(service, id);
  if (!list) throw new Error(`no list ${service}.${id}`);
  return list;
};

test('a list of a service becomes options, whatever shape the service answers in', async () => {
  const workflows = listed('github', 'workflows');
  expect(filledPath(workflows.path, { repo: 'owner/name' }, workflows.whole)).toBe('/repos/owner/name/actions/workflows?per_page=100');
  expect(optionsFrom(workflows, { total_count: 1, workflows: [{ id: 161335, name: 'Deploy', path: '.github/workflows/deploy.yml' }] })).toEqual([{ value: '161335', label: 'Deploy' }]);
  expect(optionsFrom(listed('discord', 'channels'), [{ id: '1', name: 'general', type: 0 }, { id: '2', name: 'Voice', type: 2 }])).toEqual([{ value: '1', label: 'general' }]);
  expect(optionsFrom(listed('slack', 'channels'), { ok: false, error: 'invalid_auth' })).toEqual([]);
  const refs = listed('gitlab', 'refs');
  expect(filledPath(refs.path, { project: 'group/name' }, refs.whole)).toBe('/api/v4/projects/group%2Fname/repository/branches?per_page=100');
  const waiting = await dock.call('service.options', { connection: 'Nobody', list: 'repos' }, z.unknown()).catch(() => 'refused');
  expect(waiting).toBe('refused');
});

test('a started run is found among the runs of the service and read as going, passed or failed', () => {
  const watch = actionOf('github', 'workflow_wait').watch;
  if (!watch) throw new Error('the action does not wait');
  const started = Date.parse('2026-12-11T10:00:00Z');
  const run = (created: string, status: string, conclusion: string | null) => ({ created_at: created, status, conclusion, html_url: `https://example.invalid/runs/${created}` });
  const earlier = run('2026-12-11T09:00:00Z', 'completed', 'failure');
  expect(runSince(watch, { workflow_runs: [earlier] }, started)).toBeNull();
  expect(runSince(watch, { workflow_runs: [run('2026-12-11T10:00:05Z', 'in_progress', null), earlier] }, started)).toMatchObject({ done: false, passed: false });
  expect(runSince(watch, { workflow_runs: [run('2026-12-11T10:00:05Z', 'completed', 'success'), earlier] }, started)).toMatchObject({ done: true, passed: true });
  expect(runSince(watch, { workflow_runs: [run('2026-12-11T10:30:00Z', 'completed', 'success'), run('2026-12-11T10:00:05Z', 'completed', 'cancelled')] }, started)).toMatchObject({ done: true, passed: false, state: 'cancelled' });
});

test('every built-in service passes the check of a description and has its words', () => {
  for (const service of SERVICES) {
    expect(specProblem(service)).toBeNull();
    for (const action of service.actions ?? []) {
      expect(action.name.en).toBeTruthy();
      for (const field of action.fields) expect(field.words.en.label).toBeTruthy();
      const asked = actionRequest(action, Object.fromEntries(action.fields.map((field) => [field.id, 'x'])));
      if (asked.body) expect(() => JSON.parse(asked.body ?? '')).not.toThrow();
    }
  }
});

test('an empty optional field is left out of the request and a numeric field stays a number', () => {
  const merge = actionOf('github', 'merge');
  expect(actionRequest(merge, { repo: 'o/r', number: '7', how: '' }).body).toBe('{}');
  expect(actionRequest(merge, { repo: 'o/r', number: '7', how: 'squash' }).body).toBe('{"merge_method":"squash"}');
  const issue = actionOf('github', 'issue');
  expect(actionRequest(issue, { repo: 'o/r', title: 'A "quoted" title', text: '' }).body).toBe('{"title":"A \\"quoted\\" title"}');
  const reply = actionOf('telegram', 'reply');
  expect(actionRequest(reply, { channel: '-100', message: '42', text: 'ok' }).body).toBe('{"chat_id":"-100","reply_to_message_id":42,"text":"ok"}');
});

test('the first check of an event only remembers, later checks give what is new, oldest first', () => {
  const event = SERVICES.find((one) => one.id === 'github')?.events?.find((one) => one.id === 'issue');
  if (!event) throw new Error('no GitHub issue event');
  const first = freshAmong(eventRows(event, [{ id: 2, title: 'B' }, { id: 1, title: 'A' }]), null);
  expect(first).toEqual({ fresh: [], seen: ['2', '1'] });
  const next = freshAmong(eventRows(event, [{ id: 4, title: 'D' }, { id: 3, title: 'C' }, { id: 2, title: 'B' }]), first.seen);
  expect(next.fresh.map((one) => one.key)).toEqual(['3', '4']);
  expect(next.seen).toEqual(['3', '4', '2', '1']);
  expect(freshAmong(eventRows(event, [{ id: 4 }, { id: 3 }]), next.seen).fresh).toEqual([]);
  expect(withEvent('Issue {{event.number}}: {{event.title}} by {{event.user.login}}', { number: 7, title: 'Broken', user: { login: 'duck' } })).toBe('Issue 7: Broken by duck');
});

test('a product rides on an account: its descriptions pass the check and a JSON field is sent as JSON', () => {
  for (const product of CORE_PRODUCTS) {
    expect(productProblem(product)).toBeNull();
    expect(SERVICES.some((one) => one.id === product.account)).toBe(true);
  }
  const write = CORE_PRODUCTS.find((one) => one.id === 'microsoft.excel')?.actions?.find((one) => one.id === 'write');
  if (!write) throw new Error('no Excel write');
  const asked = actionRequest(write, { file: 'F1', sheet: 'Sheet 1', address: 'A1:B1', rows: '[["a", 2]]' });
  expect(asked.path).toBe("/v1.0/me/drive/items/F1/workbook/worksheets/Sheet%201/range(address='A1%3AB1')");
  expect(asked.body).toBe('{"values":[["a",2]]}');
  expect(refOf('microsoft.excel:write')).toEqual({ product: 'microsoft.excel', id: 'write' });
  expect(refOf('comment')).toEqual({ product: undefined, id: 'comment' });
});

test('every built-in action, list and event comes with an example the description agrees with', () => {
  for (const one of [...SERVICES, ...CORE_PRODUCTS]) expect({ id: one.id, bare: unexampled(one) }).toEqual({ id: one.id, bare: [] });
  for (const one of SERVICES) expect({ id: one.id, problem: specProblem(one) }).toEqual({ id: one.id, problem: null });
  for (const one of CORE_PRODUCTS) expect({ id: one.id, problem: productProblem(one) }).toEqual({ id: one.id, problem: null });
});

test('an example that the description does not agree with is told apart', () => {
  const issue = SERVICES.find((one) => one.id === 'github')?.actions?.find((one) => one.id === 'issue');
  if (!issue?.example) throw new Error('no example');
  expect(actionExampleProblem({ ...issue, body: '{"title":"{title}"}' })).toContain('the description builds {"title":"Add promo codes"}');
  expect(actionExampleProblem({ ...issue, path: '/repos/{repo}/issue' })).toContain('the description builds /repos/acme/shop/issue');
  expect(actionExampleProblem({ ...issue, example: { ...issue.example, answer: { number: 43 } } })).toContain('has no "html_url"');
});

test('a sign-in asks for the permissions of every product of its account', () => {
  const account = SERVICES.find((one) => one.id === 'microsoft');
  if (!account) throw new Error('no account');
  const before = signInOf(account)?.scope ?? '';
  const remove = addProduct({ id: 'trial.sheets', account: account.id, name: 'Trial', base: 'https://example.com', scopes: ['Trial.Read', 'User.Read'] });
  const scopes = (signInOf(account)?.scope ?? '').split(' ');
  expect(scopes).toEqual([...before.split(' '), 'Trial.Read']);
  expect(scopes.filter((one) => one === 'User.Read')).toHaveLength(1);
  remove();
  expect(signInOf(account)?.scope).toBe(before);
});

test('a description that does not agree with itself is refused with the reason', () => {
  const github = SERVICES.find((one) => one.id === 'github');
  if (!github?.actions?.[0]) throw new Error('no GitHub actions');
  const first = github.actions[0];
  expect(specProblem({ ...github, actions: [{ ...first, body: '{"body":"{missing}"}' }] })).toContain('{missing}');
  expect(specProblem({ ...github, actions: [first, first] })).toContain('twice');
  expect(specProblem({ ...github, lists: [] })).toContain('list');
  expect(specProblem({ ...github, actions: [{ ...first, name: {} }] })).toContain('name');
  expect(specProblem({ ...github, fields: [{ key: 'password' }] })).toContain('fields');
});

test('a later step reads a field of what an earlier step was answered', () => {
  const answered = JSON.stringify({ command: 'Code host: issue', passed: true, output: '201\n{"number":42,"html_url":"https://example.invalid/issues/42","user":{"login":"duck"},"labels":[{"name":"bug"}]}' });
  const steps = [{ name: 'Open the issue', note: 'Step "Open the issue": answered 201.', output: answered }];
  expect(stepValue(steps, 'step.Open the issue.number')).toBe('42');
  expect(stepValue(steps, 'step.open the issue.user.login')).toBe('duck');
  expect(stepValue(steps, 'step.Open the issue.labels.0.name')).toBe('bug');
  expect(stepValue(steps, 'step.Open the issue')).toBe('Step "Open the issue": answered 201.');
  expect(stepValue(steps, 'step.Open the issue.missing.deeper')).toBe('');
  expect(stepValue(steps, 'step.Another.number')).toBe('');
  expect(storedFields(answered).map((field) => `${field.path}=${field.sample}`)).toEqual(['number=42', 'html_url=https://example.invalid/issues/42', 'user.login=duck', 'labels.0.name=bug']);
});

