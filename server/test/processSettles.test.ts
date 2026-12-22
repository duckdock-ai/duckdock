import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { freePort } from '../src/platform/net.js';
import { listEvents, setTask } from '../src/db.js';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';
import { listenerCommand } from './kit/process.js';
import { listeningInodes, portsListed } from '../src/processes/listening.js';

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

test('the listening ports are read from the process table on Linux and from lsof elsewhere', () => {
  const table = [
    '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode',
    '   0: 0100007F:1435 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 41234 1 0000000000000000 100 0 0 10 0',
    '   1: 0100007F:9C40 0100007F:1435 01 00000000:00000000 00:00000000 00000000  1000        0 41299 1 0000000000000000 20 4 30 10 -1',
  ].join('\n');
  expect([...listeningInodes(table)]).toEqual([['41234', 5173]]);
  expect(portsListed('p123\nf3\nn127.0.0.1:5173\nf4\nn[::1]:5173\nn*:8080\n')).toEqual([5173, 8080]);
});

test('a process that ends on a signal DuckDock did not send is not said to be killed from outside', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Crashes at once' }, projectShape);
  setTask(task.id, { worktree: repo });
  const run = await dock.call('process.start', { task_id: task.id, name: 'crash', command: 'kill -ABRT $$' }, started);
  expect(run.state).toBe('ended');
  expect(run.next).toContain('signal SIGABRT that DuckDock did not send');
  const said = listEvents(task.id).map((event) => event.text).join('\n');
  expect(said).toContain('ended on the signal SIGABRT, which DuckDock did not send');
  expect(said).not.toContain('from outside');
});
