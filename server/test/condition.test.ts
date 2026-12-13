import { expect, test } from 'bun:test';
import { checksOf, holds, passes } from '../src/shapes/condition.shared.js';

test('operators compare text and numbers', () => {
  expect(holds('equals', ' done ', 'done')).toBe(true);
  expect(holds('contains', 'Low Poly chair', 'low poly')).toBe(true);
  expect(holds('not_contains', 'chair', 'table')).toBe(true);
  expect(holds('empty', '  ', '')).toBe(true);
  expect(holds('greater', '10', '9')).toBe(true);
  expect(holds('less', 'apple', 'banana')).toBe(true);
  expect(holds('matches', 'v1.4.5', '^v\\d+\\.\\d+')).toBe(true);
  expect(holds('matches', 'x', '(')).toBe(false);
});

test('checks combine with all or any and read only stored checks', () => {
  const checks = checksOf(JSON.stringify([{ left: '{{a}}', operator: 'equals', right: 'yes' }, { left: '{{b}}', operator: 'greater', right: '3' }, { left: 'x', operator: 'unknown', right: '' }]));
  expect(checks).toHaveLength(2);
  const fill = (text: string) => text.replace('{{a}}', 'yes').replace('{{b}}', '2');
  expect(passes(checks, 'all', fill)).toBe(false);
  expect(passes(checks, 'any', fill)).toBe(true);
  expect(checksOf('not json')).toEqual([]);
});
