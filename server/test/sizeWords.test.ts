import { expect, test } from 'bun:test';
import { sizeText, type SizeWords } from '../../web/src/platform/units.js';

const MIB = 1_048_576;
const words: SizeWords = { bytes: (n) => `${n} b`, kb: (n) => `${n} kb`, mb: (n) => `${n} mb`, gb: (n) => `${n} gb` };

test('a size is worded by the dictionary, from bytes to gigabytes', () => {
  expect(sizeText(words, 512)).toBe('512 b');
  expect(sizeText(words, 1536)).toBe('2 kb');
  expect(sizeText(words, 3 * MIB)).toBe('3 mb');
  expect(sizeText(words, 1536 * MIB)).toBe('1.5 gb');
});
