import { expect, test } from 'bun:test';
import { curveOf, labelSize, labelSpot, pointOn, type Frame, type Point, type Size } from '../../web/src/knowledge/linkLabels.js';

const BLOCK: Size = { w: 190, h: 56 };

const MIDDLE = 0.5;
const box = (x: number, y: number): Frame => ({ x, y, ...BLOCK });
const covers = (at: Point, label: Size, one: Frame) => at.x + label.w / 2 > one.x && at.x - label.w / 2 < one.x + one.w && at.y + label.h / 2 > one.y && at.y - label.h / 2 < one.y + one.h;

const from = box(0, 0);
const to = box(1000, 0);
const between = box(405, 0);
const below = box(405, 90);
const path = `M${from.x + from.w},${from.y + from.h / 2} C${from.x + from.w + 200},${from.y + from.h / 2} ${to.x - 200},${to.y + to.h / 2} ${to.x},${to.y + to.h / 2}`;

test('a link label shown on a dense page sits on its line and clear of every box, never over a box name', () => {
  const curve = curveOf(path);
  expect(curve).not.toBeNull();
  if (!curve) return;
  const label = labelSize('20 uses');
  const boxes = [from, to, between, below];
  expect(boxes.some((one) => covers(pointOn(curve, MIDDLE), label, one))).toBe(true);
  const at = labelSpot(curve, label, boxes, MIDDLE);
  expect(boxes.filter((one) => covers(at, label, one))).toEqual([]);
  expect(at.y).toBeCloseTo(from.y + from.h / 2, 0);
});

test('a link label stays at the middle of its line when nothing is in the way', () => {
  const curve = curveOf(path);
  if (!curve) throw new Error('no curve');
  expect(labelSpot(curve, labelSize('20 uses'), [from, to], MIDDLE)).toEqual(pointOn(curve, MIDDLE));
});

test('a path that is not one curve gives no curve, so the label keeps the place the line gives', () => {
  expect(curveOf('M0,0 L10,10')).toBeNull();
});
