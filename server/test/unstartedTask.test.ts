import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const DOWN = 'The model server is down';
const idShape = z.object({ id: z.string() });
const reportShape = z.object({ held: z.object({ text: z.string(), unstarted: z.boolean().optional() }).nullish() });
const taskShape = z.object({ id: z.string(), status: z.string(), decides: z.boolean().optional(), waiting: z.object({ kind: z.string() }).nullable().optional(), report: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const weekShape = z.object({ score: z.object({ tasks: z.number(), failed: z.number(), first_time: z.number() }) });
const runShape = z.array(z.object({ steps: z.array(z.object({ status: z.string(), note: z.string() })) }));

let dock: Instance;
let repo: string;
let projectId: string;
let agentId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Never started' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = (await dock.call('connection.create', { name: 'Down model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: 'http://127.0.0.1:9', models: 'fake' }, idShape)).id;
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 0, checked = ?, reason = ?, detail = ? WHERE id = ?', [Date.now(), 'unknown', DOWN, connection]);
  db.close();
  agentId = (await dock.call('agent.create', { name: 'Coder on a down model', runtime: 'duckdock', connection_id: connection, model: 'fake' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(repo, { recursive: true, force: true }); });

const taskOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const heldOf = (task: { report: string }) => reportShape.parse(JSON.parse(task.report)).held;

test('a task whose run never started is stopped with the reason, offers no decision and is not scored', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Write a section of the readme', description: 'Explain how to run the tests.', agent_id: agentId, start: true }, idShape);
  const ended = await until(async () => { const now = await taskOf(task.id); return now && now.status !== 'ready' && now.status !== 'running' ? now : undefined; }, WAIT_MS, 'the refused run to end');
  expect(ended.status).toBe('blocked');
  expect(ended.decides).toBe(false);
  expect(ended.waiting?.kind).toBe('stopped');
  const held = heldOf(ended);
  expect(held?.unstarted).toBe(true);
  expect(held?.text).toContain('did not start');
  expect(held?.text).toContain(DOWN);
  const steps = (await dock.get(`/api/tasks/${task.id}/runs`, runShape))[0]?.steps ?? [];
  expect(steps.map((s) => s.status)).toEqual(['stopped']);
  expect(steps[0]?.note).toContain(DOWN);
  const refused = await dock.call('task.approve', { id: task.id }, z.unknown()).then(() => '', (e: unknown) => String(e));
  expect(refused).toContain('does not wait for your decision');
  const week = await dock.call('report.week', { project_id: projectId }, weekShape);
  expect(week.score).toMatchObject({ tasks: 0, failed: 0, first_time: 0 });
  await dock.call('task.update', { id: task.id, status: 'ready' }, z.unknown());
  const tried = await until(async () => { const all = (await dock.get(`/api/tasks/${task.id}/runs`, runShape)).flatMap((run) => run.steps); return all.length > 1 && all.every((s) => s.status === 'stopped') ? all : undefined; }, WAIT_MS, 'the start to be tried again');
  expect(tried.length).toBe(2);
}, TEST_WITHIN_MS);
