import { expect, test } from 'bun:test';
import { waitingElsewhere } from '../src/notify/projectState.shared.js';
import { middleCut } from '../../web/src/platform/middleCut.js';

const waits = (project_id: string) => ({ project_id, status: 'review', waiting: { kind: 'accept', people: ['anna'] }, author: '' });

test('For me in a quiet project names the other projects where something waits for this person', () => {
  const tasks = [waits('bridge'), waits('game'), waits('game'), { project_id: 'docs', status: 'running', waiting: null, author: '' }];
  expect(waitingElsewhere(tasks, 'anna', 'bridge').map((one) => [one.project_id, one.waiting])).toEqual([['game', 2]]);
  expect(waitingElsewhere(tasks, 'anna', 'game').map((one) => one.project_id)).toEqual(['bridge']);
});

test('a long branch or path is cut in the middle so both ends stay readable', () => {
  expect(middleCut('duck/short', 28)).toBe('duck/short');
  const cut = middleCut('/tmp/home/worktrees/6f0262d1b25e7905c346c46c4415d410/8f686f419221eab8', 24);
  expect(cut).toHaveLength(24);
  expect(cut.startsWith('/tmp/home/w')).toBe(true);
  expect(cut.endsWith('9221eab8')).toBe(true);
});
