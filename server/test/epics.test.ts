import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const made = z.object({ id: z.string(), status: z.string(), kind: z.string(), parent_id: z.string().nullable() });
const stateShape = z.object({ tasks: z.array(made) });

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Epics' }, z.object({ id: z.string() }))).id;
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

const create = (title: string, more: Record<string, unknown> = {}) => dock.call('task.create', { project_id: projectId, title, ...more }, made);
const change = (id: string, more: Record<string, unknown>) => dock.call('task.update', { id, ...more }, made);
const statusOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((one) => one.id === id)?.status;
const refusal = (asked: Promise<unknown>) => asked.then(() => '', (e: unknown) => String(e));

test('an epic holds tasks, is never run itself and closes when all its tasks are done', async () => {
  const epic = await create('Promo codes', { kind: 'epic' });
  expect(epic.kind).toBe('epic');
  const first = await create('Store the codes', { parent_id: epic.id });
  const second = await create('Show the discount', { parent_id: epic.id });
  expect(first.parent_id).toBe(epic.id);
  expect(await refusal(change(epic.id, { status: 'ready' }))).not.toBe('');
  expect(await refusal(create('An epic in an epic', { kind: 'epic', parent_id: epic.id }))).not.toBe('');
  expect(await refusal(create('In a task', { parent_id: first.id }))).not.toBe('');
  await change(first.id, { status: 'done' });
  expect(await statusOf(epic.id)).toBe('backlog');
  await change(second.id, { status: 'done' });
  expect(await statusOf(epic.id)).toBe('done');
  await create('One more', { parent_id: epic.id });
  expect(await statusOf(epic.id)).toBe('backlog');
});

test('a task moved out of an epic no longer holds it open, and the epic it moves into follows it', async () => {
  const from = await create('Loyalty points', { kind: 'epic' });
  const into = await create('Free shipping', { kind: 'epic' });
  const done = await create('Count the points', { parent_id: from.id });
  const open = await create('Show the banner', { parent_id: from.id });
  const closed = await create('Set the threshold', { parent_id: into.id });
  await change(done.id, { status: 'done' });
  await change(closed.id, { status: 'done' });
  expect(await statusOf(from.id)).toBe('backlog');
  expect(await statusOf(into.id)).toBe('done');
  await change(open.id, { parent_id: into.id });
  expect(await statusOf(from.id)).toBe('done');
  expect(await statusOf(into.id)).toBe('backlog');
  await change(open.id, { parent_id: null });
  expect(await statusOf(into.id)).toBe('done');
});

test('deleting an epic leaves its tasks, and deleting the last open task closes the epic', async () => {
  const epic = await create('Gift cards', { kind: 'epic' });
  const kept = await create('Sell a card', { parent_id: epic.id });
  const dropped = await create('Print a card', { parent_id: epic.id });
  await change(kept.id, { status: 'done' });
  await dock.call('task.delete', { id: dropped.id }, z.unknown());
  expect(await statusOf(epic.id)).toBe('done');
  await dock.call('task.delete', { id: epic.id }, z.unknown());
  const left = (await dock.get('/api/state', stateShape)).tasks.find((one) => one.id === kept.id);
  expect(left?.parent_id ?? null).toBeNull();
});
