import { expect, test } from 'bun:test';
import { compare, FEWEST_EXAMPLES, wilson } from '../src/evals/stats.shared.js';

const pairs = (n: number, a: number, b: number) => Array.from({ length: n }, () => ({ a, b }));

test('a check says better only when the interval of the difference over the examples is clear of zero, and never on a handful of examples', () => {
  expect(compare(pairs(2, 0, 1)).verdict).toBe('unclear');
  expect(compare(pairs(FEWEST_EXAMPLES - 1, 0, 1)).verdict).toBe('unclear');
  expect(compare(pairs(10, 0, 1))).toMatchObject({ verdict: 'better', value: 1 });
  expect(compare([...pairs(6, 1, 1), ...pairs(2, 0, 1), ...pairs(2, 1, 0)])).toMatchObject({ verdict: 'unclear', value: 0 });
  expect(compare([...pairs(6, 1, 1), ...pairs(2, 0, 1), ...pairs(2, 1, 0)]).more).toBeGreaterThan(0);
  expect(compare(pairs(40, 1, 1)).verdict).toBe('same');
  expect(compare(pairs(10, 1, 0)).verdict).toBe('worse');
  const share = wilson(7, 10);
  expect(share.low).toBeCloseTo(0.397, 2);
  expect(share.high).toBeCloseTo(0.892, 2);
});
