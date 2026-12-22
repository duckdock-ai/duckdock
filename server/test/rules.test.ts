import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const idShape = z.object({ id: z.string() });
const checkShape = z.object({ left: z.string(), operator: z.string(), right: z.string() });
const ruleShape = z.object({ id: z.string(), name: z.string(), event: z.string(), command: z.string(), checks: z.array(checkShape), input: z.record(z.string(), z.string()), decides: z.boolean(), position: z.number(), from_set: z.string(), shipped: z.string(), turned_on_by: z.string() });
const setShape = z.object({ id: z.string(), name: z.string(), shipped: z.string(), rules: z.array(ruleShape) });
const holdShape = z.object({ by: z.string(), why: z.string(), rule_id: z.string().nullable() });
const taskShape = z.object({ id: z.string(), status: z.string(), gate: z.object({ state: z.string(), blocks: z.boolean(), holds: z.array(holdShape) }).optional() });
const eventShape = z.object({ kind: z.string(), actor: z.string(), text: z.string() });
const decisionShape = z.array(z.object({ kind: z.string(), decider_kind: z.string(), decider: z.string(), rule_id: z.string().nullable() }));

let dock: Instance;
const repos: string[] = [];
beforeAll(async () => { dock = await startInstance(); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); for (const repo of repos) rmSync(repo, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', z.object({ tasks: z.array(taskShape) }))).tasks.find((one) => one.id === id);
const settled = (id: string) => until(async () => { const now = (await taskOf(id))?.status; return now === 'done' || now === 'review' ? now : undefined; }, WAIT_MS, 'the task to settle');
const feedOf = (id: string) => dock.get(`/api/tasks/${id}/events`, z.array(eventShape));
const sets = () => dock.call('rule_set.list', {}, z.array(setShape));
const shipped = async (key: string) => { const found = (await sets()).find((one) => one.shipped === key); if (!found) throw new Error(`no shipped set ${key}`); return found; };

async function project(name: string, riskPaths: object[] = []) {
  const repo = repository({ 'README.md': 't\n' });
  repos.push(repo);
  const id = (await dock.call('project.create', { repo_path: repo, name }, idShape)).id;
  await dock.call('project.update', { id, isolation: 'off', check_command: 'true', risk_paths: riskPaths }, z.unknown());
  return id;
}
async function startedIn(projectId: string, title: string, steps: object[]) {
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: title, purpose: 'Rules.', steps }, idShape);
  return (await dock.call('task.create', { project_id: projectId, title, pipeline: pipeline.id, start: true }, idShape)).id;
}
const checkPassed = JSON.stringify([{ left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' }]);
const writing = (file: string) => [{ name: 'Write', type: 'command', settings: { command: `mkdir -p $(dirname ${file}) && echo x > ${file}` } }, { name: 'Check', type: 'check' }];
const accepting = (file: string) => [...writing(file), { name: 'Agree', type: 'human', settings: { criteria: checkPassed }, next: { pass: 'done' } }];
const merging = (file: string) => [...writing(file), { name: 'Agree', type: 'human', settings: { criteria: checkPassed } }, { name: 'Merge', type: 'merge' }];

test('every shipped set uses only public primitives: events a person can pick, commands that allow rules, values a task or the event has', async () => {
  const events = (await dock.call('rule.events', {}, z.array(z.object({ name: z.string(), fields: z.array(z.string()) })))).map((one) => one.name);
  const allowed = await dock.call('rule.commands', {}, z.array(z.object({ name: z.string(), decides: z.boolean() })));
  const all = await sets();
  expect(all.filter((one) => one.shipped).map((one) => one.shipped)).toEqual(['solo', 'team', 'many_projects', 'make_it_a_check', 'system_problems', 'keep_fresh']);
  for (const set of all.filter((one) => one.shipped)) {
    for (const rule of set.rules) {
      expect(events).toContain(rule.event);
      const command = allowed.find((one) => one.name === rule.command);
      expect(command).toBeDefined();
      expect(rule.decides).toBe(command?.decides ?? false);
    }
    const target = await project(`Shipped ${set.shipped}`);
    const applied = await dock.call('rule_set.apply', { set_id: set.id, project_id: target }, z.array(ruleShape));
    expect(applied.filter((one) => one.from_set === set.id).map((one) => one.command)).toEqual(set.rules.map((one) => one.command));
  }
}, TEST_WITHIN_MS);

test('a command says for itself whether rules may run it, and a decision stays a person\'s unless the rule allows it', async () => {
  const target = await project('Rule use');
  const allowed = (await dock.call('rule.commands', {}, z.array(z.object({ name: z.string() })))).map((one) => one.name);
  expect(allowed).toEqual(expect.arrayContaining(['task.approve', 'decision.hold', 'evidence.assess_risk', 'task.comment']));
  expect(allowed).not.toContain('task.delete');
  const base = { project_id: target, name: 'Try', event: 'task.waits', input: { id: '{{task.id}}' } };
  await expect(dock.call('rule.save', { ...base, command: 'task.delete' }, z.unknown())).rejects.toThrow('400');
  await expect(dock.call('rule.save', { ...base, command: 'task.approve' }, z.unknown())).rejects.toThrow('400');
  await expect(dock.call('rule.save', { ...base, command: 'task.approve', decides: true, checks: [{ left: '{{task.nowhere}}', operator: 'equals', right: 'x' }] }, z.unknown())).rejects.toThrow('400');
  await expect(dock.call('rule.save', { ...base, command: 'task.approve', decides: true, checks: [{ left: '{{event.outcome}}', operator: 'equals', right: 'pass' }] }, z.unknown())).rejects.toThrow('400');
  expect(await dock.call('rule.save', { ...base, command: 'task.approve', decides: true }, ruleShape)).toMatchObject({ decides: true, turned_on_by: expect.any(String) });
}, TEST_WITHIN_MS);

test('a rule fires on any event the harness emits and reads the event\'s fields', async () => {
  const target = await project('Step event');
  await dock.call('rule.save', { project_id: target, name: 'Note the check', event: 'step.finished', checks: [{ left: '{{event.kind}}', operator: 'equals', right: 'check' }], command: 'task.comment', input: { id: '{{task.id}}', text: 'The check ended with {{event.outcome}}' } }, ruleShape);
  const task = await startedIn(target, 'Checked and noted', accepting('docs/a.txt'));
  await settled(task);
  const feed = await until(async () => { const lines = await feedOf(task); return lines.some((one) => one.text === 'The check ended with pass') ? lines : undefined; }, WAIT_MS, 'the rule to comment');
  expect(feed.find((one) => one.text === 'The check ended with pass')?.actor).toBe('Note the check');
  expect(feed.some((one) => one.text.includes('Note the check') && one.text.includes('task.comment'))).toBe(true);
}, TEST_WITHIN_MS);

test('the shipped team set behaves like the old ladder: low risk is accepted by its rule, high risk is held', async () => {
  const target = await project('Team set', [{ pattern: 'billing/**', level: 'high', why: 'Money moves here' }]);
  await dock.call('rule_set.apply', { set_id: (await shipped('team')).id, project_id: target }, z.unknown());
  const low = await startedIn(target, 'Low and green', accepting('docs/b.txt'));
  const high = await startedIn(target, 'High and green', accepting('billing/b.txt'));
  expect(await until(async () => ((await taskOf(low))?.status === 'done' ? 'done' : undefined), WAIT_MS, 'the rule to accept')).toBe('done');
  const [logged] = await dock.call('decision.log', { task_id: low }, decisionShape);
  expect(logged).toMatchObject({ kind: 'auto_accepted', decider_kind: 'rule' });
  expect(logged?.decider).toContain('Accept a small task');
  expect(await settled(high)).toBe('review');
  const held = await until(async () => { const gate = (await taskOf(high))?.gate; return gate?.holds.length ? gate : undefined; }, WAIT_MS, 'the rule to hold');
  expect(held.holds[0]?.by).toContain('Hold the decision');
  await expect(dock.call('task.approve', { id: high }, z.unknown())).rejects.toThrow('409');
  const risk = (await dock.call('evidence.of', { task_id: high }, z.object({ records: z.array(z.object({ kind: z.string(), status: z.string(), data: z.record(z.string(), z.unknown()) })) }))).records.find((one) => one.kind === 'risk');
  expect(risk).toMatchObject({ status: 'failed', data: expect.objectContaining({ places: 'high', touched: [expect.objectContaining({ path: 'billing/b.txt', why: 'Money moves here' })] }) });
}, TEST_WITHIN_MS);

test('a hold put by a rule stands only while its conditions pass', async () => {
  const target = await project('Live hold', [{ pattern: 'billing/**', level: 'high', why: '' }]);
  await dock.call('rule_set.apply', { set_id: (await shipped('team')).id, project_id: target }, z.unknown());
  const task = await startedIn(target, 'Held then calm', accepting('billing/c.txt'));
  await until(async () => ((await taskOf(task))?.gate?.holds.length ? true : undefined), WAIT_MS, 'the rule to hold');
  await dock.call('project.update', { id: target, risk_paths: [] }, z.unknown());
  await dock.call('evidence.assess_risk', { task_id: task }, z.unknown());
  expect((await taskOf(task))?.gate?.holds).toEqual([]);
}, TEST_WITHIN_MS);

test('a merge rule merges a small task with a passed check, and the report counts what it would have taken', async () => {
  const target = await project('Merge rule');
  const before = await startedIn(target, 'Accepted by a person', merging('docs/c.txt'));
  await settled(before);
  await dock.call('rule_set.apply', { set_id: (await shipped('team')).id, project_id: target }, z.unknown());
  await dock.call('evidence.assess_risk', { task_id: before }, z.unknown());
  await dock.call('task.approve', { id: before }, z.unknown());
  const merged = await startedIn(target, 'Merged by the rule', merging('docs/d.txt'));
  expect(await until(async () => ((await taskOf(merged))?.status === 'done' ? 'done' : undefined), WAIT_MS, 'the rule to merge')).toBe('done');
  const report = await dock.call('rule.report', { project_id: target }, z.object({ rules: z.array(z.object({ name: z.string(), took: z.number(), would: z.number(), people: z.number(), undone: z.number() })) }));
  expect(report.rules.find((one) => one.name === 'Merge a small task')).toMatchObject({ took: 1, would: 1, people: 1, undone: 0 });
}, TEST_WITHIN_MS);

test('a shipped set is viewed and copied, not changed; the copy is changed and used', async () => {
  const team = await shipped('team');
  const [first] = team.rules;
  await expect(dock.call('rule.save', { set_id: team.id, id: first?.id, name: 'Mine', event: 'task.waits', command: 'evidence.assess_risk', input: { task_id: '{{task.id}}' } }, z.unknown())).rejects.toThrow('409');
  const copy = await dock.call('rule_set.copy', { id: team.id, name: 'Our team' }, setShape);
  expect(copy.rules.map((one) => one.name)).toEqual(team.rules.map((one) => one.name));
  const hold = copy.rules.find((one) => one.command === 'decision.hold');
  await dock.call('rule.save', { set_id: copy.id, id: hold?.id, name: 'Hold when the check fails', event: 'evidence.recorded', checks: [{ left: '{{event.kind}}', operator: 'equals', right: 'check' }, { left: '{{event.status}}', operator: 'equals', right: 'failed' }], command: 'decision.hold', input: { task_id: '{{task.id}}' } }, ruleShape);
  const target = await project('Copied set');
  const applied = await dock.call('rule_set.apply', { set_id: copy.id, project_id: target }, z.array(ruleShape));
  expect(applied.find((one) => one.command === 'decision.hold')).toMatchObject({ name: 'Hold when the check fails', event: 'evidence.recorded', from_set: copy.id });
  expect((await shipped('team')).rules.find((one) => one.command === 'decision.hold')?.event).toBe('task.waits');
}, TEST_WITHIN_MS);
