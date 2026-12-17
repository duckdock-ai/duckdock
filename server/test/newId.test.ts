import { expect, test } from 'bun:test';
import { newId } from '../src/db/core.js';

const MANY = 300_000;
const WORD_ONLY = /^[0-9a-f]+$/;

test('row ids stay unique across far more rows than one table holds in a test run', () => {
  const made = new Set<string>();
  for (let i = 0; i < MANY; i += 1) made.add(newId());
  expect(made.size).toBe(MANY);
});

test('a row id is one word, so links, file names and agent answers that carry it read it whole', () => {
  expect(newId()).toMatch(WORD_ONLY);
});
