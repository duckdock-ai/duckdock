import { expect, test } from 'bun:test';
import { hasMarks, mapActOf, type MapPress } from '../../web/src/review/mapKeys.js';

const press = (key: string, more: Partial<MapPress> = {}): MapPress => ({ key, taken: false, withModifier: false, typing: false, inside: true, ...more });
const bare = { query: '', group: null, lens: false, picked: null };

test('a map key acts only when the focus is in the map, not when the pointer only hovers it', () => {
  expect(mapActOf(press('Escape'))).toBe('clear');
  expect(mapActOf(press('Escape', { inside: false }))).toBeNull();
  expect(mapActOf(press('1', { inside: false }))).toBeNull();
});

test('a press a dialog or a menu already took is left to it', () => {
  expect(mapActOf(press('Escape', { taken: true }))).toBeNull();
  expect(mapActOf(press('/', { taken: true }))).toBeNull();
});

test('while typing only Escape reaches the map, and keys with a modifier never do', () => {
  expect(mapActOf(press('/', { typing: true }))).toBeNull();
  expect(mapActOf(press('d', { typing: true }))).toBeNull();
  expect(mapActOf(press('Escape', { typing: true }))).toBe('clear');
  expect(mapActOf(press('d', { withModifier: true }))).toBeNull();
});

test('Escape claims the press only when there is a search, a group, a lens or a picked card to clear', () => {
  expect(hasMarks(bare)).toBe(false);
  expect(hasMarks({ ...bare, query: '   ' })).toBe(false);
  expect(hasMarks({ ...bare, query: 'map' })).toBe(true);
  expect(hasMarks({ ...bare, group: 'server' })).toBe(true);
  expect(hasMarks({ ...bare, lens: true })).toBe(true);
  expect(hasMarks({ ...bare, picked: 'area:server' })).toBe(true);
});
