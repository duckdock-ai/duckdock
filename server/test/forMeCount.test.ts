import { expect, test } from 'bun:test';
import { tasksForMe } from '../src/notify/projectState.shared.js';
import { checkClaims } from '../../web/src/tasks/checkClaims.js';

const ME = 'me';
const task = (id: string, kind: string | null, more: { people?: string[]; epic?: boolean; updated?: number } = {}) => ({
  id, kind: more.epic ? 'epic' : 'task', author: ME, updated: more.updated ?? 0, waiting: kind ? { kind, people: more.people ?? [], why: '' } : null,
});
const nothingSnoozed = () => false;

test('the chat and For me count the same waiting tasks, whatever the chat was told before', () => {
  const tasks = [task('accept', 'accept'), task('held', 'held'), task('unfinished', 'unfinished'), task('running', null), task('theirs', 'accept', { people: ['someone else'] }), task('epic', 'accept', { epic: true })];
  expect(tasksForMe(tasks, ME, 'mine', nothingSnoozed).map((one) => one.id)).toEqual(['held', 'unfinished', 'accept']);
  expect(tasksForMe(tasks, ME, 'mine', (_kind, id) => id === 'held').map((one) => one.id)).toEqual(['unfinished', 'accept']);
});

test('a check the agent only claims is never shown as run when no tool call ran it', () => {
  const claims = checkClaims([{ command: 'make test', passed: true }, { command: 'bun test', passed: true }], [{ kind: 'links', items: ['make test'] }]);
  expect(claims).toEqual([{ command: 'make test', passed: true, ran: false }, { command: 'bun test', passed: true, ran: true }]);
});
