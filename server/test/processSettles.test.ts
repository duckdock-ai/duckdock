import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { freePort } from '../src/platform/net.js';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';
import { listenerCommand } from './kit/process.js';

const ENDS_WITHIN_MS = 10_000;
const projectShape = z.object({ id: z.string() });
const started = z.object({ id: z.string(), state: z.string(), port: z.number().nullable(), offered_port: z.number(), exit_code: z.number().nullable(), output: z.string().optional(), next: z.string() });
const stateShape = z.object({ processes: z.array(z.object({ id: z.string() })) });

let dock: App;
let repo: string;
let projectId: string;
let elsewhere: number;

beforeAll(async () => {
  dock = await startApp();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Settles' }, projectShape)).id;
  elsewhere = await freePort();
  await dock.call('project.update', { id: projectId, commands: [
    { name: 'missing', command: 'echo "vite: command not found" >&2; exit 127' },
    { name: 'offered', command: listenerCommand('"$PORT"') },
    { name: 'own', command: listenerCommand(String(elsewhere)) },
  ] }, z.unknown());
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

async function stopped(id: string): Promise<void> {
  await dock.call('process.stop', { id }, z.unknown());
  await until(async () => ((await dock.get('/api/state', stateShape)).processes.some((p) => p.id === id) ? undefined : true), ENDS_WITHIN_MS, 'the process to stop');
}

test('a command that fails at once answers with its exit and output, not with an address', async () => {
  const run = await dock.call('process.run', { project_id: projectId, name: 'missing' }, started);
  expect(run.state).toBe('ended');
  expect(run.exit_code).toBe(127);
  expect(run.port).toBeNull();
  expect(run.output).toContain('vite: command not found');
  expect(run.next).toContain('exit code 127');
});

test('a server that listens on the offered port answers with that port', async () => {
  const run = await dock.call('process.run', { project_id: projectId, name: 'offered' }, started);
  expect(run.state).toBe('running');
  expect(run.port).toBe(run.offered_port);
  await stopped(run.id);
});

test('a server that ignores PORT answers with the port it really listens on', async () => {
  const run = await dock.call('process.run', { project_id: projectId, name: 'own' }, started);
  expect(run.state).toBe('running');
  expect(run.port).toBe(elsewhere);
  expect(run.next).toContain(`not on port ${run.offered_port}`);
  await stopped(run.id);
});
