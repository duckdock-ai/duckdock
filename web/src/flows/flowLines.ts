import type { Point } from '../platform/api';

export type LineRoute = number[];
export interface LineEnds { from: Point; to: Point }

export const LINE_STUB = 28;
const LANE_GAP = 44;
const LANE_STEP = 18;
const CORNER = 10;
const HALF = 2;
const SNAP = 10;

const snap = (value: number) => Math.round(value / SNAP) * SNAP;

export function defaultRoute({ from, to }: LineEnds, clearBelow: number, span: number): LineRoute {
  if (to.x - from.x >= LINE_STUB * HALF) return [snap((from.x + to.x) / HALF)];
  const lane = snap(Math.max(clearBelow, from.y, to.y) + LANE_GAP + span * LANE_STEP);
  return [snap(from.x + LINE_STUB), lane, snap(to.x - LINE_STUB)];
}

const xAt = (corner: number) => HALF * Math.floor(corner / HALF);
const yAt = (corner: number) => (corner % HALF ? corner : corner - 1);

export function cornersOf(route: LineRoute, { from, to }: LineEnds): Point[] {
  const corners: Point[] = [];
  for (let corner = 0; corner <= route.length; corner++) {
    const yIndex = yAt(corner);
    const y = yIndex < 0 ? from.y : yIndex >= route.length ? to.y : route[yIndex] ?? to.y;
    corners.push({ x: route[xAt(corner)] ?? from.x, y });
  }
  return corners;
}

export function cornerFree(route: LineRoute, corner: number): boolean {
  const yIndex = yAt(corner);
  return yIndex >= 0 && yIndex < route.length;
}

export function movedCorner(route: LineRoute, corner: number, to: Point): LineRoute {
  const next = [...route];
  next[xAt(corner)] = snap(to.x);
  const yIndex = yAt(corner);
  if (yIndex >= 0 && yIndex < next.length) next[yIndex] = snap(to.y);
  return next;
}

export function withoutCorner(route: LineRoute, corner: number): LineRoute | null {
  const yIndex = yAt(corner);
  if (route.length < HALF + 1 || yIndex < 0 || yIndex >= route.length) return null;
  const partner = yIndex + 1 < route.length ? yIndex + 1 : yIndex - 1;
  return route.filter((_, i) => i !== yIndex && i !== partner);
}

const distanceTo = (p: Point, a: Point, b: Point) => {
  const x = Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), p.x));
  const y = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), p.y));
  return Math.hypot(p.x - x, p.y - y);
};

export function splitAt(route: LineRoute, ends: LineEnds, at: Point): LineRoute {
  const points = [ends.from, ...cornersOf(route, ends), ends.to];
  let nearest = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c, d] = [points[i], points[i + 1], points[nearest], points[nearest + 1]];
    if (a && b && c && d && distanceTo(at, a, b) < distanceTo(at, c, d)) nearest = i;
  }
  if (nearest === 0) return [snap(at.x), ends.from.y, ...route];
  if (nearest === points.length - HALF) return [...route, ends.to.y, snap(at.x)];
  const index = nearest - 1;
  const kept = route[index] ?? 0;
  const across = nearest % HALF ? snap(at.y) : snap(at.x);
  return [...route.slice(0, index), kept, across, kept, ...route.slice(index + 1)];
}

function drawable(points: Point[]): Point[] {
  const kept: Point[] = [];
  for (const point of points) {
    const last = kept.at(-1);
    if (last && last.x === point.x && last.y === point.y) continue;
    const before = kept.at(-HALF);
    if (before && last && ((before.x === last.x && last.x === point.x) || (before.y === last.y && last.y === point.y))) kept.pop();
    kept.push(point);
  }
  return kept;
}

const toward = (from: Point, to: Point, by: number): Point => {
  const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  return { x: from.x + ((to.x - from.x) / length) * by, y: from.y + ((to.y - from.y) / length) * by };
};

export function linePath(route: LineRoute, ends: LineEnds): { path: string; points: Point[] } {
  const points = drawable([ends.from, ...cornersOf(route, ends), ends.to]);
  const parts = [`M ${ends.from.x} ${ends.from.y}`];
  for (let i = 1; i < points.length - 1; i++) {
    const [before, corner, after] = [points[i - 1], points[i], points[i + 1]];
    if (!before || !corner || !after) continue;
    const radius = Math.min(CORNER, Math.hypot(corner.x - before.x, corner.y - before.y) / HALF, Math.hypot(after.x - corner.x, after.y - corner.y) / HALF);
    const enter = toward(corner, before, radius);
    const leave = toward(corner, after, radius);
    parts.push(`L ${enter.x} ${enter.y} Q ${corner.x} ${corner.y} ${leave.x} ${leave.y}`);
  }
  parts.push(`L ${ends.to.x} ${ends.to.y}`);
  return { path: parts.join(' '), points };
}

export function middleOf(points: Point[]): Point {
  let best = { length: -1, at: points[0] ?? { x: 0, y: 0 } };
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b] = [points[i], points[i + 1]];
    if (!a || !b) continue;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length > best.length) best = { length, at: { x: (a.x + b.x) / HALF, y: (a.y + b.y) / HALF } };
  }
  return best.at;
}

export const shiftedRoute = (route: LineRoute, by: Point): LineRoute => route.map((value, i) => value + (i % HALF ? by.y : by.x));
