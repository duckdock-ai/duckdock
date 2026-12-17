import { expect, test } from 'bun:test';
import { acrossProjects, waitingOnMe } from '../src/people/forMe.shared.js';

type Status = 'backlog' | 'ready' | 'running' | 'review' | 'blocked' | 'done';
const task = (project_id: string, status: Status, more: { waiting?: { kind: 'accept' | 'stopped' | 'question'; people: string[] }; author?: string; kind?: 'task' | 'epic'; archived?: number } = {}) => ({ project_id, status, waiting: null, author: '', ...more });

const tasks = [
  task('bridge', 'running'),
  task('bridge', 'running', { author: 'bob' }),
  task('bridge', 'review', { waiting: { kind: 'accept', people: ['anna'] } }),
  task('bridge', 'review', { waiting: { kind: 'accept', people: ['bob'] } }),
  task('bridge', 'blocked', { waiting: { kind: 'stopped', people: ['anna', 'bob'] } }),
  task('game', 'review', { waiting: { kind: 'question', people: [] } }),
  task('game', 'blocked', { waiting: { kind: 'stopped', people: ['bob'] } }),
  task('game', 'running', { kind: 'epic' }),
  task('game', 'running', { archived: 1 }),
  task('docs', 'done'),
];

test('the line across projects counts every running task, and what waits for this person or is stuck for them, from the For me rule', () => {
  const anna = acrossProjects(tasks, 'anna');
  expect(anna.total).toEqual({ running: 2, waiting: 2, stuck: 1 });
  expect(anna.projects).toEqual([{ project_id: 'bridge', running: 2, waiting: 1, stuck: 1 }, { project_id: 'game', running: 0, waiting: 1, stuck: 0 }]);
  expect(acrossProjects(tasks, 'bob').total).toEqual({ running: 2, waiting: 2, stuck: 2 });
});

test('with no people every waiting task is everyone\'s, and the waiting count with stuck matches the For me badge', () => {
  const alone = acrossProjects(tasks, null);
  expect(alone.total).toEqual({ running: 2, waiting: 3, stuck: 2 });
  expect(alone.total.waiting + alone.total.stuck).toBe(waitingOnMe(tasks, null));
  const anna = acrossProjects(tasks, 'anna');
  expect(anna.total.waiting + anna.total.stuck).toBe(waitingOnMe(tasks, 'anna'));
});
