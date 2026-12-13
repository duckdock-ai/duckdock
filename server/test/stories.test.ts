import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { repository, startInstance, type Instance } from './instance.js';

const made = z.object({ id: z.string(), status: z.string(), kind: z.string(), parent_id: z.string().nullable() });
const stateShape = z.object({ tasks: z.array(made) });

let dock: Instance;
let repo: string;
let projectId: string;

beforeAll(async () => {
  dock = await startInstance();
  repo = repository({ 'README.md': 'A repository for tests\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Stories' }, z.object({ id: z.string() }))).id;
});

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

const create = (title: string, more: Record<string, unknown> = {}) => dock.call('task.create', { project_id: projectId, title, ...more }, made);
const change = (id: string, more: Record<string, unknown>) => dock.call('task.update', { id, ...more }, made);
const statusOf = async (id: string) => (await dock.get('/api/state', stateShape)).tasks.find((one) => one.id === id)?.status;
const refusal = (asked: Promise<unknown>) => asked.then(() => '', (e: unknown) => String(e));

test('a story holds tasks, is never run itself and closes when all its tasks are done', async () => {
  const story = await create('Promo codes', { kind: 'story' });
  expect(story.kind).toBe('story');
  const first = await create('Store the codes', { parent_id: story.id });
  const second = await create('Show the discount', { parent_id: story.id });
  expect(first.parent_id).toBe(story.id);
  expect(await refusal(change(story.id, { status: 'ready' }))).not.toBe('');
  expect(await refusal(create('A story in a story', { kind: 'story', parent_id: story.id }))).not.toBe('');
  expect(await refusal(create('In a task', { parent_id: first.id }))).not.toBe('');
  await change(first.id, { status: 'done' });
  expect(await statusOf(story.id)).toBe('backlog');
  await change(second.id, { status: 'done' });
  expect(await statusOf(story.id)).toBe('done');
  await create('One more', { parent_id: story.id });
  expect(await statusOf(story.id)).toBe('backlog');
});

test('a task moved out of a story no longer holds it open, and the story it moves into follows it', async () => {
  const from = await create('Loyalty points', { kind: 'story' });
  const into = await create('Free shipping', { kind: 'story' });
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

test('deleting a story leaves its tasks, and deleting the last open task closes the story', async () => {
  const story = await create('Gift cards', { kind: 'story' });
  const kept = await create('Sell a card', { parent_id: story.id });
  const dropped = await create('Print a card', { parent_id: story.id });
  await change(kept.id, { status: 'done' });
  await dock.call('task.delete', { id: dropped.id }, z.unknown());
  expect(await statusOf(story.id)).toBe('done');
  await dock.call('task.delete', { id: story.id }, z.unknown());
  const left = (await dock.get('/api/state', stateShape)).tasks.find((one) => one.id === kept.id);
  expect(left?.parent_id ?? null).toBeNull();
});
