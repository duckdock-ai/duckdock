import { expect, test } from 'bun:test';
import { columnOrder } from '../../web/src/tasks/columnOrder.js';

const card = (id: string, updated: number, waiting = false) => ({ id, updated, waiting: waiting ? { kind: 'accept' as const, people: [] } : null });

test('in a column the tasks waiting for a person come first, each part oldest first', () => {
  const cards = [card('a', 1), card('b', 5, true), card('c', 2), card('d', 3, true)];
  expect([...cards].sort(columnOrder).map((one) => one.id)).toEqual(['d', 'b', 'a', 'c']);
});
