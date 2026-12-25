import { expect, test } from 'bun:test';
import { pairedSteps } from '../../web/src/review/chartPairs.js';

test('steps between the same two states become one arrow, each letter at the head it belongs to', () => {
  const paired = pairedSteps([
    { from: 'none', to: 'one', label: 'A' },
    { from: 'one', to: 'none', label: 'C' },
    { from: 'none', to: 'done', label: 'B' },
    { from: 'done', to: 'none', label: 'B' },
    { from: 'one', to: 'two', label: 'A' },
    { from: 'one', to: 'two', label: 'B, D' },
    { from: 'two', to: 'two', label: 'E' },
    { from: 'two', to: 'two', label: 'F' },
    { from: 'two', to: 'one', label: '' },
  ]);
  expect(paired).toEqual([
    { from: 'none', to: 'one', both: true, head: 'A', tail: 'C', middle: '' },
    { from: 'none', to: 'done', both: true, head: '', tail: '', middle: 'B' },
    { from: 'one', to: 'two', both: true, head: 'A, B, D', tail: '', middle: '' },
    { from: 'two', to: 'two', both: false, head: '', tail: '', middle: 'E, F' },
  ]);
});

test('a one-way step keeps its letter in the middle of its arrow', () => {
  expect(pairedSteps([{ from: 'a', to: 'b', label: 'A' }])).toEqual([{ from: 'a', to: 'b', both: false, head: '', tail: '', middle: 'A' }]);
});
