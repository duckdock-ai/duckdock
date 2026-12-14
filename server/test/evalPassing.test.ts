import { describe, expect, test } from 'bun:test';
import { passing } from '../../evals/src/passing.js';

describe('pass@1 and pass^k of an eval case', () => {
  test('all trials passing give 1 for both', () => {
    expect(passing([1, 1, 1], 3, 1)).toEqual({ trials: 3, passed: 3, passAt1: 1, passHatK: 1 });
  });

  test('one failed trial of three keeps pass@1 and sinks pass^3', () => {
    const judged = passing([1, 0.6, 1], 3, 1);
    expect(judged.passAt1).toBeCloseTo(2 / 3);
    expect(judged.passHatK).toBe(0);
  });

  test('pass^k is estimated without replacement from more trials than k', () => {
    expect(passing([1, 1, 1, 0], 2, 1).passHatK).toBeCloseTo(3 / 6);
  });

  test('the pass mark decides what passes', () => {
    expect(passing([0.8, 0.9], 2, 0.8).passHatK).toBe(1);
  });

  test('no trials score nothing', () => {
    expect(passing([], 3, 1)).toEqual({ trials: 0, passed: 0, passAt1: 0, passHatK: 0 });
  });
});
