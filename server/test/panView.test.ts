import { expect, test } from 'bun:test';
import { fitted, panBy, readable, ZOOM, zoomAround } from '../../web/src/platform/panView.js';

test('zooming keeps the point under the pointer where it was', () => {
  const view = { x: 40, y: 10, zoom: 1 };
  const at = { x: 300, y: 200 };
  const near = zoomAround(view, at, 2);
  expect(near.zoom).toBe(2);
  const before = { x: (at.x - view.x) / view.zoom, y: (at.y - view.y) / view.zoom };
  const after = { x: (at.x - near.x) / near.zoom, y: (at.y - near.y) / near.zoom };
  expect(after).toEqual(before);
});

test('zoom stays between its smallest and largest', () => {
  const view = { x: 0, y: 0, zoom: 1 };
  expect(zoomAround(view, { x: 0, y: 0 }, 1000).zoom).toBe(ZOOM.max);
  expect(zoomAround(view, { x: 0, y: 0 }, 0.0001).zoom).toBe(ZOOM.min);
});

test('a drag moves the picture by the same distance', () => {
  expect(panBy({ x: 5, y: 5, zoom: 2 }, { x: -20, y: 30 })).toEqual({ x: -15, y: 35, zoom: 2 });
});

test('the picture opens whole and centred, never larger than its own size', () => {
  const wide = fitted({ width: 2000, height: 500 }, { width: 1000, height: 800 }, 0);
  expect(wide.zoom).toBe(0.5);
  expect(wide.x).toBe(0);
  expect(wide.y).toBe((800 - 250) / 2);
  const small = fitted({ width: 200, height: 100 }, { width: 1000, height: 800 }, 20);
  expect(small.zoom).toBe(1);
  expect(small.x).toBe(400);
  expect(small.y).toBe(350);
});

test('a picture that fits at a readable size opens whole and centred', () => {
  const small = readable({ width: 400, height: 300 }, { width: 1000, height: 800 }, 20, 1, { x: 0, y: 0 });
  expect(small).toEqual(fitted({ width: 400, height: 300 }, { width: 1000, height: 800 }, 20));
});

test('a picture too big to read whole opens at the readable size around its start', () => {
  const big = readable({ width: 3000, height: 2000 }, { width: 1000, height: 600 }, 20, 1, { x: 1500, y: 10 });
  expect(big.zoom).toBe(1);
  expect(big.x).toBe(500 - 1500);
  expect(big.y).toBe(20);
});

test('a picture narrower than its box but too tall stays centred across', () => {
  const tall = readable({ width: 600, height: 3000 }, { width: 1000, height: 600 }, 20, 1, { x: 300, y: 1500 });
  expect(tall.zoom).toBe(1);
  expect(tall.x).toBe(200);
  expect(tall.y).toBe(300 - 1500);
});
