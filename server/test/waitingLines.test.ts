import { expect, test } from 'bun:test';
import { waitingNow } from '../../web/src/chat/waitingLines.js';

const waiting = (id: number, tasks: string[]) => ({ id, role: 'waiting', text: JSON.stringify({ tasks: tasks.map((task) => ({ id: task, title: task, kind: 'waits for a decision' })) }) });

test('every waiting task is told once, on the latest waiting line', () => {
  const now = waitingNow([waiting(1, ['a']), { id: 2, role: 'agent', text: 'hi' }, waiting(3, ['b']), waiting(4, ['a'])]);
  expect(now?.at).toBe(4);
  expect(now?.tasks.map((task) => task.id)).toEqual(['b', 'a']);
});

test('a conversation with no waiting line has no notice', () => {
  expect(waitingNow([{ id: 1, role: 'user', text: 'x' }])).toBeNull();
});
