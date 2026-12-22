import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { scriptedModel, type FakeTurn, type ScriptedModel } from './kit/model.js';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';
import { fakeServersArePaid } from './kit/server.js';
import { dollarsOf, REFERENCE_MODEL, weighedOf } from '../src/agents/prices.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const TURN_INPUT = 100_000;
const TURN_OUTPUT = 10;
const TURNS_PAID_FOR = 1.5;
const WINDOW_ABOVE_TURN = 400_000;
const idShape = z.object({ id: z.string() });
const reportShape = z.object({ held: z.object({ text: z.string() }).nullish() });
const taskShape = z.object({ id: z.string(), status: z.string(), report: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const runShape = z.array(z.object({ steps: z.array(z.object({ status: z.string(), note: z.string() })) }));
const runRow = z.object({ status: z.string(), failure: z.string().nullable() });

const turnCost = dollarsOf(weighedOf(REFERENCE_MODEL, { tokens_in: TURN_INPUT, tokens_out: TURN_OUTPUT }));
const calling = (n: number): FakeTurn => ({ calls: [{ id: `c${n}`, name: 'Bash', args: JSON.stringify({ command: `echo step-${n}` }) }], input: TURN_INPUT, output: TURN_OUTPUT });

let dock: App;
let model: ScriptedModel;
let repo = '';
let projectId = '';
let agentId = '';

beforeAll(async () => {
  model = scriptedModel([{ text: 'OK' }, calling(1), calling(2), calling(3), calling(4), { text: 'Done.' }]);
  dock = await startApp();
  repo = repository({ 'README.md': 'budget\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Budget mid run' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = await dock.call('connection.create', { name: 'Gift credits', runtime: 'duckdock', auth: 'endpoint', base_url: model.url, models: 'm', budget: { amount: turnCost * TURNS_PAID_FOR, period: 'none' } }, idShape);
  await dock.call('connection.model_property_set', { id: connection.id, model: 'm', window: WINDOW_ABOVE_TURN }, z.unknown());
  await dock.call('connection.check', { id: connection.id }, z.unknown());
  agentId = (await dock.call('agent.create', { name: 'Coder on credits', runtime: 'duckdock', model: 'm', connection_id: connection.id }, idShape)).id;
}, TEST_WITHIN_MS);
const pricedAgain = fakeServersArePaid();
afterAll(async () => { pricedAgain(); await dock.stop(); model.stop(); rmSync(repo, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);

test('a run that uses up its connection budget midway stops at the next tool call and the task is stopped with the budget reason', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Echo a few steps', description: 'Run echo four times.', agent_id: agentId, start: true }, idShape);
  const ended = await until(async () => { const now = await taskOf(task.id); return now && now.status !== 'ready' && now.status !== 'running' ? now : undefined; }, WAIT_MS, 'the run to stop');
  expect(ended.status).toBe('blocked');
  const held = reportShape.parse(JSON.parse(ended.report)).held?.text ?? '';
  expect(held).toContain('Budget for "Gift credits" is used up');
  const steps = (await dock.get(`/api/tasks/${task.id}/runs`, runShape))[0]?.steps ?? [];
  expect(steps.map((s) => s.status)).toEqual(['stopped']);
  expect(steps[0]?.note).toContain('is used up');
  const db = new Database(join(dock.home, 'duckdock.db'));
  const row = runRow.parse(db.query('SELECT status, failure FROM runs WHERE task_id = ?').get(task.id));
  db.close();
  expect(row).toEqual({ status: 'error', failure: 'budget' });
  expect(model.requests.length).toBeLessThan(5);
}, TEST_WITHIN_MS);
