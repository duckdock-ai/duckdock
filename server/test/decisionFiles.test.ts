import { expect, test } from 'bun:test';
import { importsOnly } from '../src/flows/decisions.js';

const TEST_WITHIN_MS = 500;
const REPEATS = [22, 23, 24, 25, 26];

test('a rules file that only imports another is not a decision', () => {
  expect(importsOnly('@AGENTS.md\n')).toBe(true);
  expect(importsOnly('@AGENTS.md\n@docs/rules.md\n\n')).toBe(true);
  expect(importsOnly('@AGENTS.md\n\nPrices come from config.\n')).toBe(false);
});

test('a long line of at-signs is judged at once, not by trying every way to split it', () => {
  for (const n of REPEATS) {
    expect(importsOnly(`@${'!@'.repeat(n)} x`)).toBe(false);
    expect(importsOnly(`@!${'\t@!'.repeat(n)} x`)).toBe(false);
  }
}, TEST_WITHIN_MS);
