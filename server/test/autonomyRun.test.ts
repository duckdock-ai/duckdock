import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 60_000;
const COMMIT = "git -c user.name=Test -c user.email=test@example.invalid commit -qm";

const taskShape = z.object({ id: z.string(), status: z.string(), stage_id: z.string().nullable(), gate: z.object({ holds: z.array(z.object({ by: z.string() })) }).optional() });
const setShape = z.object({ id: z.string(), shipped: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const pipelineShape = z.object({ id: z.string(), stages: z.array(z.object({ id: z.string(), name: z.string() })) });
type Task = z.infer<typeof taskShape>;

let dock: Instance;
let repo: string;
const repos: string[] = [];
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Alone' }, z.object({ id: z.string() }))).id;
});
afterAll(async () => {
  await dock.stop();
  for (const one of [repo, ...repos]) rmSync(one, { recursive: true, force: true });
});

const taskAt = (id: string, held: (task: Task) => boolean, what: string) => until(async () => {
  const task = (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
  return task && held(task) ? task : undefined;
}, STEP_WITHIN_MS, what);

async function startAlone(name: string, steps: unknown[], project = projectId) {
  const pipeline = await dock.call('pipeline.save', { project_id: project, name, purpose: name, steps }, pipelineShape);
  const task = await dock.call('task.create', { project_id: project, title: name, pipeline: pipeline.id }, taskShape);
  await dock.call('task.set_autonomy', { id: task.id, autonomy: 'autonomous' }, z.unknown());
  await dock.call('task.update', { id: task.id, status: 'ready' }, z.unknown());
  return { pipeline, task };
}

test('an autonomous task passes its person step and runs to the merge without anyone', async () => {
  const { task } = await startAlone('Alone to main', [
    { name: 'Change', type: 'command', settings: { command: `echo alone > ALONE.txt && git add -A && ${COMMIT} 'Alone'` } },
    { name: 'Accept', type: 'human' },
    { name: 'Merge', type: 'merge' },
  ]);
  await taskAt(task.id, (t) => t.status === 'done', 'the task to finish on its own');
  expect(git(repo, 'show', 'main:ALONE.txt')).toBe('alone');
}, TEST_WITHIN_MS);

test('an autonomous task still calls the person when a check fails', async () => {
  const { pipeline, task } = await startAlone('Alone but broken', [
    { name: 'Break', type: 'command', settings: { command: 'exit 3' } },
    { name: 'Accept', type: 'human' },
    { name: 'Merge', type: 'merge' },
  ]);
  const stopped = await taskAt(task.id, (t) => t.status === 'review', 'the task to wait for the person');
  expect(stopped.stage_id).toBe(pipeline.stages.find((s) => s.name === 'Break')?.id ?? '');
}, TEST_WITHIN_MS);

test('a supervised task waits at the person step as before', async () => {
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Watched', purpose: 'Watched', steps: [{ name: 'Accept', type: 'human' }] }, pipelineShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Watched', pipeline: pipeline.id, start: true }, taskShape);
  const waiting = await taskAt(task.id, (t) => t.status === 'review', 'the task to wait');
  expect(waiting.stage_id).toBe(pipeline.stages[0]?.id ?? '');
}, TEST_WITHIN_MS);

test('the rules decide first: an autonomous task that touches a risky place is held and waits for the person', async () => {
  const risky = repository({ 'README.md': 'A risky repository\n' });
  repos.push(risky);
  const project = (await dock.call('project.create', { repo_path: risky, name: 'Risky alone' }, z.object({ id: z.string() }))).id;
  await dock.call('project.update', { id: project, risk_paths: [{ pattern: 'billing/**', level: 'high', why: 'Money moves here' }] }, z.unknown());
  const team = (await dock.call('rule_set.list', {}, z.array(setShape))).find((one) => one.shipped === 'team');
  await dock.call('rule_set.apply', { set_id: team?.id ?? '', project_id: project }, z.unknown());
  const { task } = await startAlone('Alone into billing', [
    { name: 'Change', type: 'command', settings: { command: `mkdir -p billing && echo money > billing/pay.txt && git add -A && ${COMMIT} 'Pay'` } },
    { name: 'Accept', type: 'human' },
    { name: 'Merge', type: 'merge' },
  ], project);
  const held = await taskAt(task.id, (t) => !!t.gate?.holds.length, 'the rule to hold the task');
  expect(held.status).toBe('review');
  expect(held.gate?.holds[0]?.by).toContain('Hold the decision');
}, TEST_WITHIN_MS);

test('a task already waiting when DuckDock starts goes on under its autonomy', async () => {
  const pipeline = await dock.call('pipeline.save', { project_id: projectId, name: 'Waiting at start', purpose: 'Waiting at start', steps: [
    { name: 'Change', type: 'command', settings: { command: `echo restarted > RESTARTED.txt && git add -A && ${COMMIT} 'Restarted'` } },
    { name: 'Accept', type: 'human' },
    { name: 'Merge', type: 'merge' },
  ] }, pipelineShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Waiting at start', pipeline: pipeline.id, start: true }, taskShape);
  await taskAt(task.id, (t) => t.status === 'review', 'the task to wait');
  await dock.call('decision.hold', { task_id: task.id }, z.unknown());
  await dock.call('task.set_autonomy', { id: task.id, autonomy: 'autonomous' }, z.unknown());
  await dock.call('decision.release', { task_id: task.id }, z.unknown());
  expect((await taskAt(task.id, () => true, 'the task')).status).toBe('review');
  await dock.restart();
  await taskAt(task.id, (t) => t.status === 'done', 'the task to go on after the start');
  expect(git(repo, 'show', 'main:RESTARTED.txt')).toBe('restarted');
}, TEST_WITHIN_MS);
