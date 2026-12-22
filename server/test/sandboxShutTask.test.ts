import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { realpathSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';
import { until } from './kit/wait.js';
import { DUCKDOCK_HOME } from '../src/platform/home.js';

const HELD_WITHIN_MS = 30_000;
const TEST_WITHIN_MS = 60_000;
const shut = realpathSync(dirname(DUCKDOCK_HOME));
const NEVER_REACHED = 'http://127.0.0.1:9';

const idShape = z.object({ id: z.string() });
const reportShape = z.object({ held: z.object({ text: z.string(), unstarted: z.boolean().optional() }).nullish() });
const taskShape = z.object({ id: z.string(), status: z.string(), report: z.string().optional() });
const stateShape = z.object({ tasks: z.array(taskShape) });

let dock: App;
let repo: string;

beforeAll(async () => {
  dock = await startApp({ env: { CLAUDE_CONFIG_DIR: shut } });
  repo = repository({ 'README.md': 'A repository for tests\n' });
}, TEST_WITHIN_MS);

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

test('a task whose copy lies where its runtime may not write stops as not started with the reason, before any model is asked', async () => {
  const project = await dock.call('project.create', { repo_path: repo, name: 'Shut' }, idShape);
  const connection = await dock.call('connection.create', { name: 'Unused model', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: NEVER_REACHED, models: 'fake' }, idShape);
  const db = new Database(join(dock.home, 'duckdock.db'));
  db.run('UPDATE connections SET ok = 1, checked = ? WHERE id = ?', [Date.now(), connection.id]);
  db.close();
  const agent = await dock.call('agent.create', { name: 'Coder in a shut place', runtime: 'claude-code', connection_id: connection.id, model: 'fake', prompt: 'Write the file.' }, idShape);
  const task = await dock.call('task.create', { project_id: project.id, title: 'Write a file', agent_id: agent.id, start: true }, idShape);
  const held = await until(async () => {
    const one = (await dock.get('/api/state', stateShape)).tasks.find((each) => each.id === task.id);
    return one?.status === 'blocked' ? one : undefined;
  }, HELD_WITHIN_MS, 'the task to stop as not started');
  const report = reportShape.parse(JSON.parse(held.report ?? '{}')).held;
  expect(report?.unstarted).toBe(true);
  const text = report?.text ?? '';
  expect(text).toContain('Claude Code does not let its agent write inside');
  expect(text).toContain(`Choose a folder outside ${shut}`);
}, TEST_WITHIN_MS);
