import { expect, test } from 'bun:test';
import { stepWord } from '../../web/src/platform/stepWord.js';

const words = { stepStates: { held: 'waits for a decision', answered: 'answered', done: 'passed' }, stepResults: { pass: 'passed' }, outcomes: { pass: 'next', changes: 'remarks' } };

test('a step of the run says what happened to it: an answered hold is answered, a passed step passed', () => {
  expect(stepWord(words, { status: 'held', outcome: null }, true)).toBe('answered');
  expect(stepWord(words, { status: 'held', outcome: null }, false)).toBe('waits for a decision');
  expect(stepWord(words, { status: 'done', outcome: 'pass' }, true)).toBe('passed');
  expect(stepWord(words, { status: 'done', outcome: 'changes' }, true)).toBe('remarks');
});
