import { expect, test } from 'bun:test';
import { counted, ordinal, pluralWord } from '../src/platform/plural.shared.js';

const FILES_RU = { one: 'файл', few: 'файла', many: 'файлов', other: 'файла' };
const FILES_EN = { one: 'file', other: 'files' };

test('a count takes the word form its language needs', () => {
  expect([1, 2, 5, 11, 21, 22, 25, 101].map((n) => counted('ru', n, FILES_RU))).toEqual(['1 файл', '2 файла', '5 файлов', '11 файлов', '21 файл', '22 файла', '25 файлов', '101 файл']);
  expect([0, 1, 2].map((n) => counted('en', n, FILES_EN))).toEqual(['0 files', '1 file', '2 files']);
  expect(pluralWord('ru', 1.5, FILES_RU)).toBe('файла');
});

test('an English ordinal takes its suffix', () => {
  const suffixes = { one: 'st', two: 'nd', few: 'rd', other: 'th' };
  expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23].map((n) => ordinal('en', n, suffixes))).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd']);
});
