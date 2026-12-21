import { expect, test } from 'bun:test';
import { lastWaitingLines } from '../../web/src/chat/waitingLines.js';
import type { ChatLine } from '../../web/src/platform/api.js';

const waiting = (id: number, tasks: string[]): ChatLine => ({ id, project_id: 'p', ts: id, role: 'waiting', text: JSON.stringify({ tasks: tasks.map((task) => ({ id: task, title: task, kind: 'waits for a decision' })) }), images: '[]', outcome: '' });

test('a task that waits again is shown only on its latest waiting line', () => {
  const latest = lastWaitingLines([waiting(1, ['a']), waiting(2, ['b']), waiting(3, ['a'])]);
  expect(latest.get('a')).toBe(3);
  expect(latest.get('b')).toBe(2);
});
