import { expect, test } from 'bun:test';
import { STATUSES } from '../src/db.js';
import { TASK_STATES, releasable, showsStep, namedByStep } from '../src/shapes/taskStates.shared.js';

test('the engine states are one list: storage, the status editor and the moves read the same one', () => {
  expect(STATUSES).toBe(TASK_STATES);
});

test('a task stands at its step while ready, running or waiting for a person; a card also names the step a stopped task stopped at', () => {
  expect(TASK_STATES.filter(namedByStep)).toEqual(['ready', 'running', 'review']);
  expect(TASK_STATES.filter(showsStep)).toEqual(['ready', 'running', 'review', 'blocked']);
});

test('a release holds the tasks one rule names, on the screen and on the server: plain tasks that wait or are done, not held elsewhere and holding nothing', () => {
  expect(releasable({ kind: 'task', status: 'review' }, false)).toBe(true);
  expect(releasable({ status: 'done' }, false)).toBe(true);
  expect(releasable({ kind: 'story', status: 'review' }, false)).toBe(false);
  expect(releasable({ kind: 'task', status: 'running' }, false)).toBe(false);
  expect(releasable({ kind: 'task', status: 'review', archived: 1 }, false)).toBe(false);
  expect(releasable({ kind: 'task', status: 'review', release_id: 'r1' }, false)).toBe(false);
  expect(releasable({ kind: 'task', status: 'review' }, true)).toBe(false);
});
