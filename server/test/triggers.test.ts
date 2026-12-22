import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';


const projectShape = z.object({ id: z.string() });
const triggerShape = z.object({ id: z.string(), enabled: z.boolean(), next: z.number().nullable(), last_task: z.string().nullable() });
const stateShape = z.object({ tasks: z.array(z.object({ id: z.string(), title: z.string(), author: z.string().optional() })), triggers: z.array(triggerShape) });
const pipelineShape = z.object({ id: z.string() });
const refusal = z.object({ error: z.string() });

let dock: Instance;
let repo: string;
let projectId: string;
let pipelineId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Schedules' }, projectShape)).id;
  pipelineId = (await dock.call('pipeline.save', { project_id: projectId, name: 'Only a person', purpose: 'Nothing runs.', steps: [{ name: 'Accept', type: 'human' }] }, pipelineShape)).id;
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

const titled = async (title: string) => (await dock.get('/api/state', stateShape)).tasks.filter((t) => t.title === title);

test('a switched-off schedule has no next time and firing by hand still works', async () => {
  const saved = await dock.call('trigger.save', { project_id: projectId, name: 'Off', cron: '0 9 * * 1-5', title: 'Fired by hand', pipeline_id: pipelineId, enabled: false }, triggerShape);
  expect(saved.next).toBeNull();
  await dock.call('trigger.fire', { id: saved.id }, z.object({ task_id: z.string() }));
  expect((await titled('Fired by hand')).length).toBe(1);
});

test('a line that is not a schedule is refused with the reason', async () => {
  const answer = await dock.call('trigger.save', { project_id: projectId, name: 'Bad', cron: 'every day', title: 'Never' }, refusal).catch((e: unknown) => String(e));
  expect(String(answer)).toContain('every day');
});
