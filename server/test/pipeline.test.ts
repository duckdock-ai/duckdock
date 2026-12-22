import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { git, repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 60_000;

const taskShape = z.object({ id: z.string(), status: z.string(), stage_id: z.string().nullable() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const pipelineShape = z.object({ id: z.string(), stages: z.array(z.object({ id: z.string(), name: z.string() })) });
const projectShape = z.object({ id: z.string() });
type Task = z.infer<typeof taskShape>;

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Tests' }, projectShape)).id;
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

const taskNow = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const taskAt = (id: string, held: (task: Task) => boolean, what: string) => until(async () => { const task = await taskNow(id); return task && held(task) ? task : undefined; }, STEP_WITHIN_MS, what);

test('a pipeline of commands alone takes a task to a merge the person accepted', async () => {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId,
    name: 'Commands only',
    purpose: 'No agent takes part.',
    steps: [
      { name: 'Change', type: 'command', settings: { command: "echo made > MADE.txt && git add -A && git -c user.name=Test -c user.email=test@example.invalid commit -qm 'Made'" } },
      { name: 'Accept', type: 'human' },
      { name: 'Merge', type: 'merge' },
    ],
  }, pipelineShape);
  const accept = pipeline.stages.find((s) => s.name === 'Accept');
  const task = await dock.call('task.create', { project_id: projectId, title: 'Make a file', pipeline: pipeline.id, start: true }, taskShape);

  const waiting = await taskAt(task.id, (t) => t.status === 'review', 'the task to wait for the person');
  expect(waiting.stage_id).toBe(accept?.id ?? '');
  expect(existsSync(join(repo, 'MADE.txt'))).toBe(false);

  await dock.call('task.approve', { id: task.id }, z.unknown());
  await taskAt(task.id, (t) => t.status === 'done', 'the task to finish');
  expect(git(repo, 'show', 'main:MADE.txt')).toBe('made');
}, TEST_WITHIN_MS);

test('a failing command sends the task to the person instead of going on', async () => {
  const pipeline = await dock.call('pipeline.save', {
    project_id: projectId,
    name: 'Fails',
    purpose: 'The command fails.',
    steps: [{ name: 'Break', type: 'command', settings: { command: 'exit 3' } }, { name: 'Merge', type: 'merge' }],
  }, pipelineShape);
  const task = await dock.call('task.create', { project_id: projectId, title: 'Break', pipeline: pipeline.id, start: true }, taskShape);
  const stopped = await taskAt(task.id, (t) => t.status !== 'running' && t.status !== 'ready', 'the task to stop');
  expect(stopped.status).toBe('review');
  expect(stopped.stage_id).toBe(pipeline.stages.find((s) => s.name === 'Break')?.id ?? '');
  expect(git(repo, 'log', '--oneline', 'main').split('\n').some((line) => line.includes('Break'))).toBe(false);
}, TEST_WITHIN_MS);
