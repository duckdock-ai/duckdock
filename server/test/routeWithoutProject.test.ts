import { expect, test } from 'bun:test';
import { HOME_VIEW, VIEW_QUERY, viewInQuery, viewNamed } from '../../web/src/platform/viewAddress.js';

test('a view opened without a project keeps its name in the address', () => {
  expect(viewInQuery(null, 'agents')).toBe(true);
  expect(viewNamed('/', `?${VIEW_QUERY}=agents&id=reviewer`)).toBe('agents');
});

test('the home view, settings and a project view keep their own addresses', () => {
  expect(viewInQuery(null, HOME_VIEW)).toBe(false);
  expect(viewInQuery(null, 'settings')).toBe(false);
  expect(viewInQuery('abc', 'agents')).toBe(false);
  expect(viewNamed('/p/abc/board', '')).toBe('board');
  expect(viewNamed('/', '')).toBeUndefined();
});
