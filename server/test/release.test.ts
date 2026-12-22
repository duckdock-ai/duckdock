import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const STEP_WITHIN_MS = 20_000;
const TEST_WITHIN_MS = 60_000;
const taskShape = z.object({ id: z.string(), title: z.string(), description: z.string(), status: z.string(), status_id: z.string().optional(), release_id: z.string().nullable().optional() });
const stateShape = z.object({ tasks: z.array(taskShape) });
const made = z.object({ id: z.string() });
type Task = z.infer<typeof taskShape>;

let dock: Instance;
let repo: string;
let projectId: string;
let stagedId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Releases' }, made)).id;
  await dock.call('project.statuses', { project_id: projectId, statuses: [
    { name: 'Backlog', state: 'backlog' }, { name: 'Queued', state: 'ready' }, { name: 'In progress', state: 'running' },
    { name: 'Waiting on you', state: 'review' }, { id: 'staged', name: 'On staging', state: 'review' },
    { name: 'Done', state: 'done' }, { id: 'released', name: 'Released', state: 'done' }, { name: 'Stopped', state: 'blocked' },
  ] }, z.unknown());
  stagedId = (await dock.call('pipeline.save', {
    project_id: projectId, name: 'To staging', purpose: 'A change goes to staging and waits there for a release.',
    steps: [{ name: 'Change', type: 'command', settings: { command: 'true' } }, { name: 'On staging', type: 'human', status: 'staged' }],
  }, made)).id;
  const releaseId = (await dock.call('pipeline.save', {
    project_id: projectId, name: 'Release', purpose: 'Everything on staging goes out together.',
    steps: [{ name: 'Ship', type: 'command', settings: { command: 'true' } }],
  }, made)).id;
  await dock.call('project.release', { project_id: projectId, from: 'staged', pipeline_id: releaseId, to: 'released' }, z.unknown());
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

const taskNow = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((t) => t.id === id);
const taskAt = (id: string, held: (task: Task) => boolean, what: string) => until(async () => { const task = await taskNow(id); return task && held(task) ? task : undefined; }, STEP_WITHIN_MS, what);
const staged = async (title: string) => {
  const task = await dock.call('task.create', { project_id: projectId, title, pipeline: stagedId, start: true }, taskShape);
  return taskAt(task.id, (t) => t.status_id === 'staged', `${title} to reach staging`);
};

test('a release gathers what waits on staging and, when it ends, the tasks are accepted and released', async () => {
  const [first, second] = [await staged('First change'), await staged('Second change')];
  const release = await dock.call('release.create', { project_id: projectId }, taskShape);
  expect(release.description).toContain('First change');
  expect(release.description).toContain('Second change');
  expect((await taskNow(first.id))?.release_id).toBe(release.id);
  await taskAt(release.id, (t) => t.status === 'done', 'the release to finish');
  for (const task of [first, second]) expect((await taskAt(task.id, (t) => t.status === 'done', 'the held task to finish')).status_id).toBe('released');
  const again = await dock.call('release.create', { project_id: projectId }, taskShape).catch(() => 'refused');
  expect(again).toBe('refused');
}, TEST_WITHIN_MS);

test('a task that is still in the queue cannot be put into a release by hand', async () => {
  const waiting = await dock.call('task.create', { project_id: projectId, title: 'Not built yet' }, taskShape);
  const refused = await dock.call('release.create', { project_id: projectId, task_ids: [waiting.id] }, taskShape).catch(() => 'refused');
  expect(refused).toBe('refused');
});
