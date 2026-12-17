import { expect, test } from 'bun:test';
import { glanceOf } from '../../web/src/tasks/glance.js';

const empty = { changed: null, review: null, claims: null, shots: 0, runs: [] };

test('a task with nothing to look at yet shows no places', () => {
  expect(glanceOf(empty, 0)).toEqual([]);
});

test('each place says how much there is and how fresh it is, in the order a person looks', () => {
  const report = {
    changed: [{ path: 'a.ts', added: 10, removed: 2 }, { path: 'b.png', added: null, removed: null }, { path: 'c.ts', added: 3, removed: 0 }],
    review: { ts: 300 }, claims: { ts: 200 }, shots: 2,
    runs: [{ started: 100, ended: 250 }, { started: 260, ended: null }],
  };
  expect(glanceOf(report, 1)).toEqual([
    { tab: 'report', at: 300 },
    { tab: 'diff', files: 3, added: 13, removed: 2 },
    { tab: 'diagrams', count: 1 },
    { tab: 'shots', count: 2 },
    { tab: 'run', count: 2, at: 260 },
  ]);
});
