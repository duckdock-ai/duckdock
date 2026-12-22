import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 60_000;

const taskShape = z.object({ id: z.string(), status: z.string(), title: z.string() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const pipelineShape = z.object({ id: z.string() });
const projectShape = z.object({ id: z.string() });
const refusal = z.object({ error: z.string() });

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Own commands' }, projectShape)).id;
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

const tasks = async () => (await dock.get('/api/state', stateShape)).tasks;

test('a step runs a DuckDock command with the values of its task', async () => {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId,
    name: 'Follow-up',
    purpose: 'Each task leaves another one behind.',
    steps: [{ name: 'Leave a follow-up', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'After {{task.title}}' } }],
  }, pipelineShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Ship it', pipeline: pipeline.id, start: true }, taskShape);
  await until(async () => ((await tasks()).find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the task to finish');
  expect((await tasks()).filter((t) => t.title === 'After Ship it').length).toBe(1);
}, TEST_WITHIN_MS);

test('a turned-off step is passed by: the task goes on by its line "pass" and the step does nothing', async () => {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId,
    name: 'One of two',
    purpose: 'The second follow-up is turned off.',
    steps: [
      { name: 'First follow-up', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'First after {{task.title}}' } },
      { name: 'Second follow-up', type: 'own', settings: { run: 'task.create', in_project_id: projectId, in_title: 'Second after {{task.title}}' }, policy: { off: true } },
    ],
  }, pipelineShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Pass by', pipeline: pipeline.id, start: true }, taskShape);
  await until(async () => ((await tasks()).find((t) => t.id === task.id)?.status === 'done' ? true : undefined), STEP_WITHIN_MS, 'the task to finish');
  const titles = (await tasks()).map((t) => t.title);
  expect(titles).toContain('First after Pass by');
  expect(titles).not.toContain('Second after Pass by');
}, TEST_WITHIN_MS);

test('a step with a required field left empty hands the task to the person', async () => {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId,
    name: 'Half filled',
    purpose: 'The title is missing.',
    steps: [{ name: 'Nameless', type: 'own', settings: { run: 'task.create', in_project_id: projectId } }],
  }, pipelineShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Wait for me', pipeline: pipeline.id, start: true }, taskShape);
  await until(async () => ((await tasks()).find((t) => t.id === task.id)?.status === 'review' ? true : undefined), STEP_WITHIN_MS, 'the task to wait for the person');
});

test('a command that removes something is published only right after a person step', async () => {
  const remove = { name: 'Remove', type: 'own', settings: { run: 'task.delete', in_id: '{{task.id}}' } };
  const bare = await dock.call('pipeline.save', { project_id: projectId, name: 'Bare', purpose: 'Nobody agrees.', steps: [remove] }, refusal).catch((e: unknown) => String(e));
  expect(String(bare)).toContain('task.delete');
  const agreed = await dock.call('pipeline.save', { project_id: projectId, name: 'Agreed', purpose: 'A person agrees first.', steps: [{ name: 'Agree', type: 'human' }, remove] }, pipelineShape);
  expect(agreed.id.length).toBeGreaterThan(0);
});
