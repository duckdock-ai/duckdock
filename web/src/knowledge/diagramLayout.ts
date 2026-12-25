import type { Diagram, DiagramItem, Shape } from '../../../server/src/knowledge/diagram.shared';

export interface Point { x: number; y: number }
export interface Size { w: number; h: number }
export type Place = Point & Partial<Size>;
export type Places = Record<string, Place>;
interface Box extends Size { id: string }

export const BLOCK: Size = { w: 190, h: 56 };
export const NOTE: Size = { w: 200, h: 72 };
export const ENTRY: Size = { w: 18, h: 18 };
export const EMPTY_GROUP: Size = { w: 240, h: 130 };
export const GROUP_PAD = 22;
export const GROUP_HEAD = 34;

const SIZES: Record<DiagramItem['kind'], Size> = { block: BLOCK, note: NOTE, group: EMPTY_GROUP, entry: ENTRY };
const LINE = 17;
const MAX_LINES = 8;
const TEXT: Partial<Record<DiagramItem['kind'], { chars: number; around: number }>> = { block: { chars: 24, around: 22 }, note: { chars: 29, around: 20 } };
const SHAPE_SIZES: Partial<Record<Shape, Size>> = { ellipse: { w: 190, h: 88 }, diamond: { w: 180, h: 120 }, hexagon: { w: 210, h: 72 }, slant: { w: 210, h: 64 }, cylinder: { w: 170, h: 104 }, text: { w: 190, h: 40 } };
export function sizeOf(item: Pick<DiagramItem, 'kind'> & { title?: string; shape?: Shape | undefined }, set?: Partial<Size>): Size {
  if (set?.w && set.h) return { w: set.w, h: set.h };
  const base = (item.shape ? SHAPE_SIZES[item.shape] : undefined) ?? SIZES[item.kind];
  const text = TEXT[item.kind];
  if (!text || !item.title) return base;
  return { w: base.w, h: Math.max(base.h, text.around + Math.min(MAX_LINES, Math.ceil(item.title.length / text.chars)) * LINE) };
}

function forwardLinks(ids: string[], links: [string, string][]): [string, string][] {
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  const fed = new Set<string>();
  for (const [from, to] of links) { out.get(from)?.push(to); fed.add(to); }
  const done = new Set<string>();
  const walking = new Set<string>();
  const forward: [string, string][] = [];
  const walk = (id: string) => {
    walking.add(id);
    for (const to of out.get(id) ?? []) {
      if (walking.has(to)) continue;
      forward.push([id, to]);
      if (!done.has(to)) walk(to);
    }
    walking.delete(id);
    done.add(id);
  };
  for (const id of [...ids.filter((i) => !fed.has(i)), ...ids]) if (!done.has(id)) walk(id);
  return forward;
}

function ranks(ids: string[], links: [string, string][]): Map<string, number> {
  const before = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const [from, to] of forwardLinks(ids, links)) before.get(to)?.push(from);
  const rank = new Map<string, number>();
  const FIRST = 0;
  const rankOf = (id: string): number => {
    const known = rank.get(id);
    if (known !== undefined) return known;
    const mine = Math.max(FIRST - 1, ...(before.get(id) ?? []).map(rankOf)) + 1;
    rank.set(id, mine);
    return mine;
  };
  ids.forEach(rankOf);
  return rank;
}

type Flow = 'across' | 'down';
const RANK_GAP: Record<Flow, number> = { across: 190, down: 86 };
const SIDE_GAP: Record<Flow, number> = { across: 30, down: 36 };

function layered(boxes: Box[], links: [string, string][], flow: Flow): { places: Places; size: Size } {
  const along = (b: Size) => (flow === 'across' ? b.w : b.h);
  const aside = (b: Size) => (flow === 'across' ? b.h : b.w);
  const at = (rankAxis: number, sideAxis: number): Point => (flow === 'across' ? { x: rankAxis, y: sideAxis } : { x: sideAxis, y: rankAxis });
  const rank = ranks(boxes.map((b) => b.id), links);
  const lines: Box[][] = [];
  for (const box of boxes) (lines[rank.get(box.id) ?? 0] ??= []).push(box);
  const order = new Map<string, number>();
  const places: Places = {};
  const spans = lines.map((line) => line.reduce((sum, b) => sum + aside(b), 0) + SIDE_GAP[flow] * Math.max(0, line.length - 1));
  const widest = Math.max(0, ...spans);
  let from = 0;
  lines.forEach((line, n) => {
    const pull = (b: Box) => { const sources = links.filter(([, to]) => to === b.id).map(([f]) => order.get(f)).filter((r) => r !== undefined); return sources.length ? sources.reduce((sum, r) => sum + r, 0) / sources.length : Number.MAX_SAFE_INTEGER; };
    const ordered = line.map((b) => ({ b, by: pull(b) })).sort((p, q) => p.by - q.by).map((p) => p.b);
    let side = (widest - (spans[n] ?? 0)) / 2;
    ordered.forEach((b, i) => { order.set(b.id, i); places[b.id] = at(from, side); side += aside(b) + SIDE_GAP[flow]; });
    from += Math.max(0, ...line.map(along)) + RANK_GAP[flow];
  });
  const reach = Math.max(0, from - RANK_GAP[flow]);
  return { places, size: flow === 'across' ? { w: reach, h: widest } : { w: widest, h: reach } };
}

const WANTED_SHAPE = 1.6;
const offShape = (size: Size) => Math.abs(Math.log(Math.max(size.w, 1) / Math.max(size.h, 1) / WANTED_SHAPE));

export function arrange(diagram: Diagram): Places {
  const parentOf = new Map(diagram.items.map((i) => [i.id, i.group]));
  const childIn = (id: string, group: string | undefined): string | undefined => {
    for (let at: string | undefined = id, hops = 0; at && hops <= diagram.items.length; at = parentOf.get(at), hops++) if (parentOf.get(at) === group) return at;
    return undefined;
  };
  const places: Places = {};
  const settle = (group: string | undefined): { size: Size; put: (origin: Point) => void } => {
    const puts = new Map<string, (origin: Point) => void>();
    const units: Box[] = [];
    for (const item of diagram.items) {
      if (item.group !== group) continue;
      const inner = item.kind === 'group' && diagram.items.some((i) => i.group === item.id) ? settle(item.id) : undefined;
      if (inner) puts.set(item.id, inner.put);
      units.push({ id: item.id, ...(inner ? { w: inner.size.w + GROUP_PAD * 2, h: inner.size.h + GROUP_PAD + GROUP_HEAD } : sizeOf(item)) });
    }
    const between = new Map<string, [string, string]>();
    for (const l of diagram.links) {
      const from = childIn(l.from, group);
      const to = childIn(l.to, group);
      if (from && to && from !== to) between.set(`${from} ${to}`, [from, to]);
    }
    const across = layered(units, [...between.values()], 'across');
    const down = layered(units, [...between.values()], 'down');
    const laid = offShape(across.size) <= offShape(down.size) ? across : down;
    const put = (origin: Point) => {
      for (const unit of units) {
        const at = laid.places[unit.id] ?? { x: 0, y: 0 };
        const inner = puts.get(unit.id);
        if (inner) inner({ x: origin.x + at.x + GROUP_PAD, y: origin.y + at.y + GROUP_HEAD }); else places[unit.id] = { x: origin.x + at.x, y: origin.y + at.y };
      }
    };
    return { size: laid.size, put };
  };
  settle(undefined).put({ x: 0, y: 0 });
  return places;
}

export type Frame = Point & Size;
export function framesOf(diagram: Diagram, places: Places): Map<string, Frame> {
  const frames = new Map<string, Frame>();
  const frameOf = (group: DiagramItem): Frame => {
    const known = frames.get(group.id);
    if (known) return known;
    const boxes = diagram.items.filter((i) => i.group === group.id).flatMap((i): Frame[] => { if (i.kind === 'group') return [frameOf(i)]; const at = places[i.id]; return at ? [{ x: at.x, y: at.y, ...sizeOf(i, at) }] : []; });
    const own = places[group.id] ?? { x: 0, y: 0 };
    const left = Math.min(...boxes.map((b) => b.x)) - GROUP_PAD;
    const top = Math.min(...boxes.map((b) => b.y)) - GROUP_HEAD;
    const around = boxes.length ? { x: left, y: top, w: Math.max(...boxes.map((b) => b.x + b.w)) + GROUP_PAD - left, h: Math.max(...boxes.map((b) => b.y + b.h)) + GROUP_PAD - top } : { x: own.x, y: own.y, ...EMPTY_GROUP };
    const frame = { ...around, w: Math.max(around.w, own.w ?? 0), h: Math.max(around.h, own.h ?? 0) };
    frames.set(group.id, frame);
    return frame;
  };
  for (const item of diagram.items) if (item.kind === 'group') frameOf(item);
  return frames;
}

export type Side = 'top' | 'right' | 'bottom' | 'left';
export function sidesBetween(from: Point & Size, to: Point & Size): { out: Side; into: Side } {
  const dx = to.x + to.w / 2 - (from.x + from.w / 2);
  const dy = to.y + to.h / 2 - (from.y + from.h / 2);
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { out: 'right', into: 'left' } : { out: 'left', into: 'right' };
  return dy >= 0 ? { out: 'bottom', into: 'top' } : { out: 'top', into: 'bottom' };
}

const PROBES = 12;
const MARGIN = 6;
const middleOf = (box: Frame): Point => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });
function crosses(a: Point, b: Point, box: Frame): boolean {
  for (let i = 1; i < PROBES; i++) {
    const x = a.x + ((b.x - a.x) * i) / PROBES;
    const y = a.y + ((b.y - a.y) * i) / PROBES;
    if (x > box.x - MARGIN && x < box.x + box.w + MARGIN && y > box.y - MARGIN && y < box.y + box.h + MARGIN) return true;
  }
  return false;
}

export const groupHeads = (frames: Iterable<Frame>): Frame[] => [...frames].map((f) => ({ x: f.x, y: f.y, w: f.w, h: GROUP_HEAD }));

export function sidesAround(from: Frame, to: Frame, others: Frame[]): { out: Side; into: Side } {
  const straight = sidesBetween(from, to);
  const a = middleOf(from);
  const b = middleOf(to);
  const inTheWay = others.find((box) => crosses(a, b, box));
  if (!inTheWay) return straight;
  const c = middleOf(inTheWay);
  const upright = straight.out === 'top' || straight.out === 'bottom';
  const lineAt = upright ? a.x + ((b.x - a.x) * (c.y - a.y)) / (b.y - a.y || 1) : a.y + ((b.y - a.y) * (c.x - a.x)) / (b.x - a.x || 1);
  const before = (upright ? c.x : c.y) < lineAt;
  const side: Side = upright ? (before ? 'right' : 'left') : (before ? 'bottom' : 'top');
  return { out: side, into: side };
}
