import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { errorText } from './kit/errorText.js';

const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
const taskShape = z.object({ id: z.string(), pipeline_id: z.string().nullable(), agent_id: z.string().nullable() });
const stateShape = z.object({
  agents: z.array(z.object({ id: z.string(), name: z.string() })),
  pipelines: z.array(z.object({ id: z.string(), name: z.string(), ends: z.string().optional() })),
});
const eventsShape = z.array(z.object({ kind: z.string(), detail: z.string().nullable() }));

let dock: Instance;
let repo: string;
let projectId: string;
let code: string;
let agents: Record<string, string>;

const refusal = (call: Promise<unknown>) => call.then(() => '', errorText);

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Outcomes' }, idShape)).id;
  code = (await dock.call('pipeline.save', { project_id: projectId, name: 'Code', purpose: 'A change to the code.', steps: [{ name: 'Build', type: 'work', agent: 'Coder' }, { name: 'Person', type: 'human' }, { name: 'Merge', type: 'merge' }] }, idShape)).id;
  await dock.call('project.update', { id: projectId, pipeline_id: code }, z.unknown());
  agents = Object.fromEntries((await dock.get('/api/state', stateShape)).agents.map((a) => [a.name, a.id]));
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(repo, { recursive: true, force: true }); });

test('work that changes no files and names no route goes to an agent that changes none, not to the project pipeline', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Why do webhooks get lost', changes_files: false }, taskShape);
  expect(task.pipeline_id).toBeNull();
  expect([agents.Reviewer, agents.Researcher]).toContain(task.agent_id ?? 'none');
  const change = await dock.call('task.create', { project_id: projectId, title: 'Fix the typo', changes_files: true }, taskShape);
  expect(change.pipeline_id).toBe(code);
}, TEST_WITHIN_MS);

test('a route that does not fit the result is refused with the routes that do', async () => {
  const intoCode = await refusal(dock.call('task.create', { project_id: projectId, title: 'Study the queue', changes_files: false, pipeline: code }, taskShape));
  expect(intoCode).toContain('changes no files');
  expect(intoCode).toContain('Researcher');
  expect(intoCode).not.toContain('"Coder"');
  const toReader = await refusal(dock.call('task.create', { project_id: projectId, title: 'Rename a constant', changes_files: true, agent_id: agents.Researcher }, taskShape));
  expect(toReader).toContain('Coder');
}, TEST_WITHIN_MS);

test('the route record keeps whether the task changes files', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Read the logs', changes_files: false }, taskShape);
  const events = await dock.get(`/api/tasks/${task.id}/events`, eventsShape);
  const routes = events.flatMap((e) => (e.detail?.includes('"route"') ? [z.object({ route: z.object({ changes_files: z.boolean() }) }).parse(JSON.parse(e.detail)).route.changes_files] : []));
  expect(routes).toEqual([false]);
}, TEST_WITHIN_MS);

test('a pipeline says how it ends: with a delivered change, a kept branch or a result only', async () => {
  const keeps = (await dock.call('pipeline.save', { project_id: projectId, name: 'Prototype', steps: [{ name: 'Try', type: 'work', agent: 'Coder' }, { name: 'Look', type: 'human' }] }, idShape)).id;
  const reads = (await dock.call('pipeline.save', { project_id: projectId, name: 'Study', steps: [{ name: 'Read', type: 'work', agent: 'Researcher' }, { name: 'Look', type: 'human' }] }, idShape)).id;
  const ends = Object.fromEntries((await dock.get('/api/state', stateShape)).pipelines.map((p) => [p.id, p.ends]));
  expect([ends[code], ends[keeps], ends[reads]]).toEqual(['delivers', 'keeps', 'result']);
}, TEST_WITHIN_MS);

test('a pipeline that delivers with no step before it that writes is refused', async () => {
  const said = await refusal(dock.call('pipeline.save', { project_id: projectId, name: 'Read and ship', steps: [{ name: 'Read', type: 'work', agent: 'Researcher' }, { name: 'Ship', type: 'merge' }] }, idShape));
  expect(said).toContain('no step before it changes files');
}, TEST_WITHIN_MS);
