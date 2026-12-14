import { expect, test } from 'bun:test';
import { plainCheck, type GateWords } from '../../web/src/tasks/gateWords.js';

const words: GateWords = {
  says: {
    passed: { review: 'Review passed', check: 'Check passed', goals: 'Goals covered' }, passedAny: (kind) => `${kind} passed`, notFailed: (kind) => `${kind} did not fail`,
    none: { review: 'No open review findings', goals: 'No unmet goals' }, noneAny: (kind) => `Nothing open in ${kind}`, fewer: (kind, n) => `Fewer than ${n} open in ${kind}`,
  },
  kinds: { review: 'Review', check: 'Check', goals: 'Goals' },
  operators: { equals: 'equals', not_equals: 'does not equal', contains: 'contains', not_contains: 'does not contain', empty: 'is empty', not_empty: 'is not empty', greater: 'greater than', less: 'less than', matches: 'matches the pattern' },
};
const check = (left: string, operator: 'equals' | 'not_equals' | 'less', right: string) => ({ left, operator, right, value: '', passed: false });

test('a criterion over evidence reads in plain words, anything else as written', () => {
  expect(plainCheck(words, check('{{evidence.review.open}}', 'equals', '0'))).toBe('No open review findings');
  expect(plainCheck(words, check('{{evidence.check.status}}', 'equals', 'passed'))).toBe('Check passed');
  expect(plainCheck(words, check('{{evidence.goals.status}}', 'equals', 'passed'))).toBe('Goals covered');
  expect(plainCheck(words, check('{{evidence.security.status}}', 'not_equals', 'failed'))).toBe('security did not fail');
  expect(plainCheck(words, check('{{evidence.review.open}}', 'less', '3'))).toBe('Fewer than 3 open in Review');
  expect(plainCheck(words, check('{{task.title}}', 'equals', 'x'))).toBe('{{task.title}} equals x');
});
