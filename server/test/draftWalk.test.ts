import { expect, test } from 'bun:test';
import { draftWalk } from '../../web/src/platform/draftWalk.js';

const DOORS: Record<string, string> = { name: 'identity', look: 'identity', about: 'when', prompt: 'rules', model: 'model', effort: 'model' };
const doorOf = (key: string) => DOORS[key];

test('the pointer opens a row once, fills every field behind it, and comes back before the next row', () => {
  expect(draftWalk(['name', 'about', 'look', 'prompt'], doorOf)).toEqual([
    { kind: 'open', door: 'identity' }, { kind: 'field', key: 'name' }, { kind: 'field', key: 'look' }, { kind: 'back', door: 'identity' },
    { kind: 'open', door: 'when' }, { kind: 'field', key: 'about' }, { kind: 'back', door: 'when' },
    { kind: 'open', door: 'rules' }, { kind: 'field', key: 'prompt' }, { kind: 'back', door: 'rules' },
  ]);
});

test('a field shown on the page itself is filled where it is, with no row to open', () => {
  expect(draftWalk(['read_only', 'model', 'internet', 'effort'], doorOf)).toEqual([
    { kind: 'field', key: 'read_only' }, { kind: 'field', key: 'internet' },
    { kind: 'open', door: 'model' }, { kind: 'field', key: 'model' }, { kind: 'field', key: 'effort' }, { kind: 'back', door: 'model' },
  ]);
});

test('a form without rows to open is walked field by field in the given order', () => {
  expect(draftWalk(['a', 'b'], () => undefined)).toEqual([{ kind: 'field', key: 'a' }, { kind: 'field', key: 'b' }]);
});
