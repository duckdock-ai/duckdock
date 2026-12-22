import { afterAll, beforeAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { nextWake, snoozedNow, snoozeItem } from '../src/notify/snooze.shared.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const HOUR_MS = 3_600_000;
const START_WITHIN_MS = 60_000;
const MONTH_AND_A_DAY_MS = 31 * 24 * HOUR_MS;
const made = z.object({ id: z.string() });
const snoozedShape = z.array(z.object({ kind: z.string(), id: z.string(), wait: z.string(), title: z.string(), until: z.number() }));

let dock: Instance;
let repo = '';
let taskId = '';

beforeAll(async () => {
  repo = repository({ 'README.md': '# Pond\n' });
  dock = await startInstance();
  const projectId = (await dock.call('project.create', { repo_path: repo, name: 'Pond' }, made)).id;
  taskId = (await dock.call('task.create', { project_id: projectId, title: 'Teach the ducks to swim', changes_files: true }, made)).id;
}, START_WITHIN_MS);

afterAll(async () => {
  await dock.stop();
  rmSync(repo, { recursive: true, force: true });
});

test('a snoozed item stays out of sight until its time, and can be brought back early', async () => {
  const until = Date.now() + 2 * HOUR_MS;
  await dock.call('attention.snooze', { kind: 'task', id: taskId, wait: 'accept', until }, z.unknown());
  expect(await dock.call('attention.snoozed', {}, snoozedShape)).toEqual([{ kind: 'task', id: taskId, wait: 'accept', title: 'Teach the ducks to swim', until }]);
  await expect(dock.call('attention.snooze', { kind: 'task', id: taskId, until: Date.now() + MONTH_AND_A_DAY_MS }, z.unknown())).rejects.toThrow('400');
  expect(await dock.call('attention.wake', { kind: 'task', id: taskId, wait: 'accept' }, z.object({ woke: z.boolean() }))).toEqual({ woke: true });
  expect(await dock.call('attention.snoozed', {}, snoozedShape)).toEqual([]);
});

test('a snooze ends by itself at its time, and a new kind of waiting is not covered by it', () => {
  const list = [{ kind: 'task' as const, item: snoozeItem('t1', 'accept'), until: 1000 }, { kind: 'notice' as const, item: '7', until: 500 }];
  expect(snoozedNow(list, 'task', snoozeItem('t1', 'accept'), 999)).toBeDefined();
  expect(snoozedNow(list, 'task', snoozeItem('t1', 'accept'), 1000)).toBeUndefined();
  expect(snoozedNow(list, 'task', snoozeItem('t1', 'question'), 999)).toBeUndefined();
  expect(nextWake(list, 0)).toBe(500);
  expect(nextWake(list, 600)).toBe(1000);
});
