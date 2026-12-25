export interface Point { x: number; y: number }
export interface Size { w: number; h: number }
export type Frame = Point & Size;

export interface Curve { from: Point; first: Point; second: Point; to: Point }
const CUBIC_NUMBERS = 8;
const NUMBER = /-?\d+(?:\.\d+)?(?:e-?\d+)?/gi;
export function curveOf(path: string): Curve | null {
  const numbers = (path.match(NUMBER) ?? []).map(Number);
  if (!/^M[^C]*C/.test(path.trim()) || numbers.length !== CUBIC_NUMBERS) return null;
  const [ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0, dx = 0, dy = 0] = numbers;
  return { from: { x: ax, y: ay }, first: { x: bx, y: by }, second: { x: cx, y: cy }, to: { x: dx, y: dy } };
}
const CUBIC_WEIGHT = 3;
export function pointOn(curve: Curve, t: number): Point {
  const u = 1 - t;
  const weights = [u * u * u, CUBIC_WEIGHT * u * u * t, CUBIC_WEIGHT * u * t * t, t * t * t];
  const points = [curve.from, curve.first, curve.second, curve.to];
  return points.reduce((at, p, i) => ({ x: at.x + p.x * (weights[i] ?? 0), y: at.y + p.y * (weights[i] ?? 0) }), { x: 0, y: 0 });
}

const LABEL_CHAR = 6.5;
const LABEL_PAD = 12;
const LABEL_LINE = 14;
const LABEL_MAX = 150;
export function labelSize(text: string): Size {
  const wide = text.length * LABEL_CHAR;
  const lines = Math.max(1, Math.ceil(wide / (LABEL_MAX - LABEL_PAD)));
  return { w: Math.min(LABEL_MAX, wide + LABEL_PAD), h: lines * LABEL_LINE };
}

const LABEL_FROM = 0.15;
const LABEL_TO = 0.85;
const LABEL_STEP = 0.05;
const LABEL_CLEARANCE = 4;
const overlap = (a: Frame, b: Frame): number => {
  const w = Math.min(a.x + a.w, b.x + b.w + LABEL_CLEARANCE) - Math.max(a.x, b.x - LABEL_CLEARANCE);
  const h = Math.min(a.y + a.h, b.y + b.h + LABEL_CLEARANCE) - Math.max(a.y, b.y - LABEL_CLEARANCE);
  return w > 0 && h > 0 ? w * h : 0;
};
export function labelSpot(curve: Curve, label: Size, boxes: Frame[], prefer: number): Point {
  const steps = Math.round((LABEL_TO - LABEL_FROM) / LABEL_STEP);
  const tries = Array.from({ length: steps + 1 }, (_, i) => LABEL_FROM + i * LABEL_STEP).sort((a, b) => Math.abs(a - prefer) - Math.abs(b - prefer));
  const covered = (t: number) => { const at = pointOn(curve, t); const box = { x: at.x - label.w / 2, y: at.y - label.h / 2, ...label }; return boxes.reduce((sum, one) => sum + overlap(box, one), 0); };
  let best = { t: prefer, covered: covered(prefer) };
  for (const t of [prefer, ...tries]) {
    const now = covered(t);
    if (now === 0) return pointOn(curve, t);
    if (now < best.covered) best = { t, covered: now };
  }
  return pointOn(curve, best.t);
}
