import { expect, test } from 'bun:test';
import { bulkOffers, rowMoves, type BulkTask } from '../../web/src/tasks/bulkPick.js';
import { pickRange } from '../../web/src/platform/pickRange.js';
import { personMoves, type TaskState } from '../src/shapes/taskMoves.shared.js';

const task = (id: string, status: TaskState, more: Partial<BulkTask<TaskState>> = {}): BulkTask<TaskState> => ({ id, status, kind: 'task', archived: null, ...more });
const offer = (tasks: BulkTask<TaskState>[], action: string) => bulkOffers(tasks, personMoves).find((o) => o.action === action);

test('a shift-click picks every task between the last one picked and this one, in the order they are shown', () => {
  const order = ['a', 'b', 'c', 'd', 'e'];
  expect(pickRange(order, ['b'], 'b', 'd', true)).toEqual(['b', 'c', 'd']);
  expect(pickRange(order, ['a', 'b', 'c', 'd'], 'd', 'b', false)).toEqual(['a']);
  expect(pickRange(order, ['a'], null, 'c', true)).toEqual(['a', 'c']);
  expect(pickRange(order, ['a'], 'gone', 'c', true)).toEqual(['a', 'c']);
});

test('the bar offers a move only when the rule lets at least one picked task make it, and names the ones it skips by why', () => {
  const picked = [task('q', 'ready'), task('r', 'running'), task('d', 'done'), task('b', 'backlog'), task('e', 'backlog', { kind: 'epic' })];
  const backlog = offer(picked, 'backlog');
  expect(backlog?.ready.map((x) => x.id)).toEqual(['q', 'r', 'd']);
  expect(backlog?.skipped).toEqual([{ reason: 'already', status: 'backlog', count: 1 }, { reason: 'epic', count: 1 }]);
  expect(offer(picked, 'stop')?.ready.map((x) => x.id)).toEqual(['r']);
  expect(offer(picked, 'stop')?.skipped).toEqual([{ reason: 'from', status: 'ready', count: 1 }, { reason: 'from', status: 'done', count: 1 }, { reason: 'from', status: 'backlog', count: 1 }, { reason: 'epic', count: 1 }]);
  expect(offer(picked, 'start')?.ready.map((x) => x.id)).toEqual(['d', 'b']);
  expect(offer(picked, 'done')?.ready.map((x) => x.id)).toEqual(['q', 'r', 'b']);
  expect(offer(picked, 'archive')?.ready.map((x) => x.id)).toEqual(['d']);
  expect(offer(picked, 'archive')?.skipped).toEqual([{ reason: 'unfinished', count: 4 }]);
});

test('nothing is offered that no picked task can take', () => {
  expect(offer([task('b', 'backlog')], 'stop')).toBeUndefined();
  expect(offer([task('b', 'backlog')], 'archive')).toBeUndefined();
  expect(offer([task('x', 'done', { archived: 1 })], 'backlog')).toBeUndefined();
  expect(offer([task('x', 'done', { archived: 1 })], 'restore')?.ready.map((x) => x.id)).toEqual(['x']);
});

test('a task row offers the same moves the board lets a person drag it to, and none for an epic or an archived task', () => {
  expect(rowMoves(task('r', 'running'), personMoves)).toEqual(['backlog', 'blocked', 'done']);
  expect(rowMoves(task('q', 'ready'), personMoves)).toEqual(['backlog', 'done']);
  expect(rowMoves(task('e', 'backlog', { kind: 'epic' }), personMoves)).toEqual([]);
  expect(rowMoves(task('a', 'done', { archived: 1 }), personMoves)).toEqual([]);
});

test('stop and discuss is offered for work that runs or waits in the queue, and skips the rest by their status', () => {
  const discuss = offer([task('r', 'running'), task('q', 'ready'), task('b', 'backlog'), task('d', 'done')], 'discuss');
  expect(discuss?.ready.map((x) => x.id)).toEqual(['r', 'q']);
  expect(discuss?.skipped).toEqual([{ reason: 'from', status: 'backlog', count: 1 }, { reason: 'from', status: 'done', count: 1 }]);
  expect(offer([task('b', 'backlog')], 'discuss')).toBeUndefined();
});
