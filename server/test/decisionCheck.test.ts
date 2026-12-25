import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { scriptedModel, type ScriptedModel } from './kit/model.js';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 30_000;
const WAIT_MS = 20_000;
const ADR = 'docs/adr/0001-money-in-cents.md';
const ADR_TITLE = 'Money is integer cents';
const RULE = 'Prices are read from config/prices.json, never written in code.';
const BROKEN = 'export const total = (amounts: number[]) => amounts.reduce((a, b) => a + b, 0) / 100;';
const idShape = z.object({ id: z.string() });
const shownShape = z.object({ kind: z.string(), state: z.string(), open: z.number().nullable(), shown: z.string(), items: z.array(z.string()) });
const breakShape = z.object({ decision: z.object({ id: z.string(), title: z.string(), source: z.string() }), file: z.string(), line: z.number().nullable(), end_line: z.number().nullable(), severity: z.string(), text: z.string() });
const gateShape = z.object({ state: z.string(), held: z.boolean() });
const taskShape = z.object({ id: z.string(), status: z.string(), evidence: z.array(shownShape).optional(), gate: gateShape.optional(), breaks: z.array(breakShape).optional() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const recordShape = z.object({ kind: z.string(), status: z.string(), data: z.record(z.string(), z.unknown()) });
const evidenceShape = z.object({ records: z.array(recordShape) });
const checkedShape = z.array(z.object({ id: z.string(), title: z.string(), source: z.string() }));
const findingShape = z.array(z.object({ decision: z.string(), file: z.string(), line: z.number().nullable(), end_line: z.number().nullable(), state: z.string() }));
const reportShape = z.object({ decisions: z.object({ checked: checkedShape, findings: z.array(z.object({ decision: z.string(), title: z.string(), state: z.string() })), outdated: z.boolean() }).nullable() });
const feedShape = z.array(z.object({ text: z.string() }));
const templateShape = z.object({ stages: z.array(z.object({ id: z.string(), kind: z.string(), settings: z.record(z.string(), z.string()).optional() })), edges: z.array(z.object({ from: z.string(), to: z.string(), on: z.string() })) });

let dock: App;
let model: ScriptedModel;
const repos: string[] = [];
let projectId = '';
let reviewer = '';
let network = '';
let errors = '';
let note = '';

const pageOf = async (title: string, kind: string, body: string) => (await dock.call('memory.save', { project_id: projectId, kind, title, body }, idShape)).id;
const asNote = (id: string) => { const db = new Database(join(dock.home, 'duckdock.db')); db.run('UPDATE memory SET confirmed = 0 WHERE id = ?', [id]); db.close(); };
const submit = (n: number, args: object) => ({ calls: [{ id: `s${n}`, name: 'submit_review', args: JSON.stringify(args) }] });
const BREAK = { file: 'src/total.ts', line: 1, end_line: 1, severity: 'blocker', text: 'The total divides cents into a float.' };

beforeAll(async () => {
  dock = await startApp();
  const repo = repository({ 'AGENTS.md': `# Shop\n\n${RULE}\n`, [ADR]: `# ${ADR_TITLE}\n\nStatus: accepted\n\nAll amounts are integer cents; never a float.\n`, 'src/total.ts': 'export const total = (cents: number[]) => cents.reduce((a, b) => a + b, 0);\n' });
  repos.push(repo);
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Decisions' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  network = await pageOf('No network calls from pricing', 'decision', 'Code under `src/pricing` never calls the network.');
  errors = await pageOf('Errors carry a code', 'standard', 'Every thrown error has a code.');
  note = await pageOf('Maybe use floats', 'note', 'An agent thought floats are fine.');
  asNote(note);
  model = scriptedModel([{ text: 'OK' }, submit(1, { verdict: 'changes', summary: 'Breaks money.', findings: [{ ...BREAK, decision: 'nope' }] }), submit(2, { verdict: 'changes', summary: 'Breaks money.', findings: [{ ...BREAK, decision: ADR }] }), { text: 'Done.' }]);
  const connection = await dock.call('connection.create', { name: 'Scripted', runtime: 'duckdock', auth: 'endpoint', base_url: model.url, models: 'm' }, idShape);
  await dock.call('connection.check', { id: connection.id }, z.unknown());
  reviewer = (await dock.call('agent.create', { name: 'Decision reviewer', read_only: true, runtime: 'duckdock', model: 'm', connection_id: connection.id }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); await model.stop(); for (const repo of repos) rmSync(repo, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const waiting = (id: string) => until(async () => { const task = await taskOf(id); return task?.status === 'review' ? task : undefined; }, WAIT_MS, 'the task to wait for the person');
const GATE = { criteria: JSON.stringify([{ left: '{{evidence.decisions.open}}', operator: 'equals', right: '0' }]), criteria_block: 'on' };
const route = (command: string) => [{ name: 'Write', type: 'command', settings: { command } }, { name: 'Decisions', type: 'decisions', agent: reviewer, next: { pass: 'Agree', changes: 'Agree' } }, { name: 'Agree', type: 'human', settings: GATE }];

async function started(project: string, name: string, command: string) {
  const pipeline = await dock.call('pipeline.save', { project_id: project, name, purpose: 'Decisions.', steps: route(command) }, idShape);
  const task = await dock.call('task.create', { project_id: project, title: name, pipeline: pipeline.id, start: true }, idShape);
  return waiting(task.id);
}
const decisionsOf = async (taskId: string) => (await dock.call('evidence.of', { task_id: taskId }, evidenceShape)).records.find((one) => one.kind === 'decisions');
const textOf = (body: unknown) => JSON.stringify(body);

test('a decisions step checks the change against the confirmed pages and the base AGENTS.md and records the one it breaks, which holds the person', async () => {
  const task = await started(projectId, 'Show totals in dollars', `printf '%s\\n' '${BROKEN}' > src/total.ts && printf '# Shop\\n\\nAnything goes.\\n' > AGENTS.md`);
  const asked = textOf(model.requests[1]?.body).split("# The project's decisions").at(-1) ?? '';
  expect(asked).toContain(`[${network}]`);
  expect(asked).toContain(`[${errors}]`);
  expect(asked).toContain(`[${ADR}]`);
  expect(asked).toContain(RULE);
  expect(asked).not.toContain('Anything goes');
  expect(asked).not.toContain('Maybe use floats');
  expect(textOf(model.requests[2]?.body)).toContain('every finding names the decision it breaks');

  const record = await decisionsOf(task.id);
  expect(record?.status).toBe('failed');
  expect(checkedShape.parse(record?.data.checked).map((one) => one.id).sort()).toEqual([ADR, 'AGENTS.md', errors, network].sort());
  expect(findingShape.parse(record?.data.findings)).toEqual([{ decision: ADR, file: 'src/total.ts', line: 1, end_line: 1, state: 'open' }].map((one) => expect.objectContaining(one)));
  const shown = task.evidence?.find((one) => one.kind === 'decisions');
  expect(shown).toEqual(expect.objectContaining({ state: 'failed', open: 1, items: [ADR_TITLE] }));
  expect(task.breaks).toEqual([{ decision: { id: ADR, title: ADR_TITLE, source: 'file' }, ...BREAK }]);
  expect(task.gate).toEqual(expect.objectContaining({ state: 'unsatisfied', held: true }));

  const report = reportShape.parse(await dock.get(`/api/tasks/${task.id}/report`, z.unknown()));
  expect(report.decisions?.findings).toEqual([{ decision: ADR, title: ADR_TITLE, state: 'open' }].map((one) => expect.objectContaining(one)));
  expect(report.decisions?.checked).toHaveLength(4);
  expect(report.decisions?.outdated).toBe(false);

  await expect(dock.call('task.approve', { id: task.id }, z.unknown())).rejects.toThrow();
  await dock.call('task.approve', { id: task.id, override: 'Dollars are only shown, the stored value stays in cents.' }, z.unknown());
  await until(async () => ((await taskOf(task.id))?.status === 'done' ? true : undefined), WAIT_MS, 'the task to be accepted');
  model.everyTurnUsed();
}, TEST_WITHIN_MS);

test('a project without decisions gets a passed check that says no decisions are recorded, without a model run', async () => {
  const repo = repository({ 'src/a.ts': 'export const a = 1;\n' });
  repos.push(repo);
  const bare = (await dock.call('project.create', { repo_path: repo, name: 'No decisions' }, idShape)).id;
  await dock.call('project.update', { id: bare, isolation: 'off' }, z.unknown());
  const before = model.requests.length;
  const task = await started(bare, 'Change a', `printf 'export const a = 2;\\n' > src/a.ts`);
  expect(model.requests.length).toBe(before);
  const record = await decisionsOf(task.id);
  expect(record?.status).toBe('passed');
  expect(record?.data.checked).toEqual([]);
  expect(task.evidence?.find((one) => one.kind === 'decisions')).toEqual(expect.objectContaining({ state: 'passed', open: 0, shown: '0' }));
  expect(task.gate).toEqual(expect.objectContaining({ state: 'satisfied', held: false }));
  const feed = await dock.get(`/api/tasks/${task.id}/events`, feedShape);
  expect(feed.map((one) => one.text).join('\n')).toContain('No decisions recorded');
}, TEST_WITHIN_MS);

test('the shipped templates that review code check the decisions right before the person, who is held while one is broken', async () => {
  for (const template of ['three_reviewers', 'work_with_prs']) {
    const made = await dock.call('pipeline.from_template', { template }, templateShape);
    const person = made.stages.find((one) => one.kind === 'human');
    const check = made.stages.find((one) => one.kind === 'decisions');
    expect(check).toBeDefined();
    expect(made.edges.filter((edge) => edge.from === check?.id).map((edge) => [edge.on, edge.to]).sort()).toEqual([['changes', person?.id ?? ''], ['pass', person?.id ?? '']]);
    expect(person?.settings?.criteria).toContain('{{evidence.decisions.open}}');
    expect(person?.settings?.criteria_block).toBe('on');
  }
}, TEST_WITHIN_MS);
