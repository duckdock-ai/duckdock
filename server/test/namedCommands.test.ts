import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';

const ENDS_WITHIN_MS = 10_000;
const projectShape = z.object({ id: z.string() });
const started = z.object({ id: z.string(), task_id: z.string().nullable(), name: z.string(), state: z.string(), port: z.number().nullable() });
const startedNow = started.extend({ offered_port: z.number() });
const stateShape = z.object({ processes: z.array(started) });
const printed = z.object({ text: z.string() });

let dock: App;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startApp();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Commands' }, projectShape)).id;
  await dock.call('project.update', { id: projectId, commands: [{ name: 'dev', command: 'echo "serving on $PORT"; sleep 30' }] }, z.unknown());
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

test('a named command starts in the project folder with a port, shows its output and stops', async () => {
  const run = await dock.call('process.run', { project_id: projectId, name: 'dev' }, startedNow);
  expect(run.task_id).toBeNull();
  expect(run.offered_port).toBeGreaterThan(0);
  expect(run.port).toBeNull();
  const text = await until(async () => (await dock.call('process.log', { id: run.id }, printed)).text || undefined, ENDS_WITHIN_MS, 'the command to print');
  expect(text).toContain(`serving on ${run.offered_port}`);
  const twice = await dock.call('process.run', { project_id: projectId, name: 'dev' }, started).catch((e: unknown) => String(e));
  expect(String(twice)).toContain('already running');
  await dock.call('process.stop', { id: run.id }, z.unknown());
  await until(async () => ((await dock.get('/api/state', stateShape)).processes.some((p) => p.id === run.id) ? undefined : true), ENDS_WITHIN_MS, 'the command to stop');
});

test('a name the project does not have is refused, and names must differ', async () => {
  const missing = await dock.call('process.run', { project_id: projectId, name: 'storybook' }, started).catch((e: unknown) => String(e));
  expect(String(missing)).toContain('storybook');
  const same = await dock.call('project.update', { id: projectId, commands: [{ name: 'a', command: 'true' }, { name: 'a', command: 'false' }] }, z.unknown()).catch(() => 'refused');
  expect(same).toBe('refused');
});
