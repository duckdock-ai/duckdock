import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startApp, type App } from './kit/app.js';

const TEST_WITHIN_MS = 60_000;
const idShape = z.object({ id: z.string() });
let dock: App;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startApp();
  repo = repository({ 'README.md': 'x\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Notes' }, idShape)).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(repo, { recursive: true, force: true }); });

test('a comment stays a note for people and does not move the task', async () => {
  const task = await dock.call('task.create', { project_id: projectId, title: 'Quiet one' }, idShape);
  await dock.call('task.comment', { id: task.id, text: 'Ask Sam before merging' }, z.unknown());
  const state = await dock.get('/api/state', z.object({ tasks: z.array(z.object({ id: z.string(), status: z.string(), pending_input: z.string() })) }));
  const now = state.tasks.find((t) => t.id === task.id);
  expect(now?.status).toBe('backlog');
  expect(now?.pending_input).toBe('');
  const events = await dock.get(`/api/tasks/${task.id}/events`, z.array(z.object({ kind: z.string(), text: z.string() })));
  expect(events.filter((e) => e.kind === 'comment').map((e) => e.text)).toEqual(['Ask Sam before merging']);
}, TEST_WITHIN_MS);
