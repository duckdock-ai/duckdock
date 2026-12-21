import { expect, test } from 'bun:test';
import { clearOf, focusOf, openingView, type Bounds, type Card, type OpeningMap, type Room, type Viewport } from '../../web/src/review/mapOpening.js';

const ZOOMS = { whole: 0.3, readable: 0.75 };
const CARD = { width: 280, height: 90 };
const GAP = 48;
const COLUMNS = 8;
const AREAS = 65;
const HUB = 37;

const boundsOf = (cards: Bounds[]): Bounds => {
  const x = Math.min(...cards.map((card) => card.x));
  const y = Math.min(...cards.map((card) => card.y));
  return { x, y, width: Math.max(...cards.map((card) => card.x + card.width)) - x, height: Math.max(...cards.map((card) => card.y + card.height)) - y };
};
const shown = (box: Bounds, view: Viewport, room: Room) => {
  const left = view.x + box.x * view.zoom;
  const top = view.y + box.y * view.zoom;
  return { left, top, right: left + box.width * view.zoom, bottom: top + box.height * view.zoom, inside: left >= 0 && top >= 0 && left + box.width * view.zoom <= room.width && top + box.height * view.zoom <= room.height };
};
const touches = (box: Bounds, view: Viewport, room: Room) => {
  const at = shown(box, view, room);
  return at.right > 0 && at.left < room.width && at.bottom > 0 && at.top < room.height;
};

function bigMap(): OpeningMap {
  const frame = { x: 0, y: 0, width: 0, height: 0 };
  const cards: Card[] = Array.from({ length: AREAS }, (_, i) => ({ id: `area:${i}`, x: 5000 + (i % COLUMNS) * (CARD.width + GAP), y: 2500 + Math.floor(i / COLUMNS) * (CARD.height + GAP), ...CARD }));
  const all = boundsOf([...cards, frame]);
  const hub = `area:${HUB}`;
  const links = [...cards.filter((card) => card.id !== hub).slice(0, 20).map((card) => ({ from: hub, to: card.id })), { from: 'area:1', to: 'area:2' }];
  return { all, cards, links };
}
const PANELS = [320, 400, 480, 560, 640, 760, 880, 1000].map((width) => ({ width, height: 470 }));
const FULL = { width: 1440, height: 860 };

test('a large map opens readable on its most connected area, at every panel width and full screen', () => {
  const map = bigMap();
  const hub = map.cards.find((card) => card.id === `area:${HUB}`);
  if (!hub) throw new Error('no hub');
  for (const room of [...PANELS, FULL]) {
    const view = openingView(map, room, ZOOMS);
    expect(view.zoom).toBeGreaterThanOrEqual(ZOOMS.readable);
    expect(shown(hub, view, room).inside).toBe(true);
  }
});

test('the opening of a large map shows the hub among its neighbours, not empty canvas', () => {
  const map = bigMap();
  const view = openingView(map, FULL, ZOOMS);
  const seen = map.cards.filter((card) => touches(card, view, FULL));
  expect(seen.length).toBeGreaterThan(1);
  const near = new Set(map.links.filter((link) => link.from === `area:${HUB}`).map((link) => link.to));
  expect(seen.some((card) => near.has(card.id))).toBe(true);
});

test('a map without links opens readable on a card, never on the empty corner of its frame', () => {
  const map = { ...bigMap(), links: [] };
  for (const room of [...PANELS, FULL]) {
    const view = openingView(map, room, ZOOMS);
    expect(view.zoom).toBeGreaterThanOrEqual(ZOOMS.readable);
    expect(map.cards.some((card) => shown(card, view, room).inside)).toBe(true);
  }
});

test('a tiny map still fits whole and centred', () => {
  const cards: Card[] = [{ id: 'a', x: 0, y: 0, ...CARD }, { id: 'b', x: CARD.width + GAP, y: 0, ...CARD }];
  const map = { all: boundsOf(cards), cards, links: [{ from: 'a', to: 'b' }] };
  for (const room of [...PANELS, FULL]) {
    const view = openingView(map, room, ZOOMS);
    expect(view.zoom).toBeLessThanOrEqual(1);
    const at = shown(map.all, view, room);
    expect(at.inside).toBe(true);
    expect(Math.abs(at.left - (room.width - at.right))).toBeLessThan(1);
  }
});

test('a card wider than a narrow panel opens at a readable zoom from its left edge', () => {
  const wide: Card = { id: 'wide', x: 5000, y: 3000, width: 520, height: 400 };
  const others: Card[] = Array.from({ length: AREAS }, (_, i) => ({ id: `c${i}`, x: i * 400, y: 0, ...CARD }));
  const cards = [...others, wide];
  const map = { all: boundsOf(cards), cards, links: [{ from: 'wide', to: 'c1' }, { from: 'wide', to: 'c2' }] };
  const room = { width: 320, height: 470 };
  const view = openingView(map, room, ZOOMS);
  const at = shown(wide, view, room);
  expect(view.zoom).toBeGreaterThanOrEqual(ZOOMS.readable);
  expect(at.left).toBeGreaterThanOrEqual(0);
  expect(at.top).toBeGreaterThanOrEqual(0);
  expect(at.left).toBeLessThan(room.width / 2);
});

function withTests(): OpeningMap {
  const map = bigMap();
  const tests = 'area:server/test';
  const cards = map.cards.map((card, i) => (i === 3 ? { ...card, id: tests } : card));
  return { ...map, cards, links: [...cards.filter((card) => card.id !== tests).map((card) => ({ from: tests, to: card.id })), ...map.links] };
}

test('the opening passes over test areas, which link to everything, and takes the most connected other area', () => {
  const map = withTests();
  expect(focusOf(map)?.id).toBe(`area:${HUB}`);
  const hub = map.cards.find((card) => card.id === `area:${HUB}`);
  if (!hub) throw new Error('no hub');
  for (const room of [...PANELS, FULL]) expect(shown(hub, openingView(map, room, ZOOMS), room).inside).toBe(true);
});

test('a map of test areas only still opens on its most connected one', () => {
  const map = bigMap();
  const cards = map.cards.map((card) => ({ ...card, id: `${card.id}/test` }));
  const links = map.links.map((link) => ({ from: `${link.from}/test`, to: `${link.to}/test` }));
  expect(focusOf({ cards, links })?.id).toBe(`area:${HUB}/test`);
});
test('a picked node is clear only when it lies whole in the room the picked card leaves free', () => {
  const box = { x: 100, y: 100, width: 280, height: 90 };
  const view = { x: 0, y: 0, zoom: 1 };
  expect(clearOf(box, view, { x: 0, y: 0, width: 400, height: 400 })).toBe(true);
  expect(clearOf(box, view, { x: 0, y: 0, width: 360, height: 400 })).toBe(false);
  expect(clearOf(box, view, { x: 0, y: 0, width: 400, height: 150 })).toBe(false);
  expect(clearOf(box, { x: -120, y: 0, zoom: 1 }, { x: 0, y: 0, width: 400, height: 400 })).toBe(false);
});
