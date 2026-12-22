import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import { arrowOf, BOX, boxesOf, fitting, HEAD, INSET, OPTIONS, ROOMY, type Arrow, type Box, type Drawn, type Laid, type Point, type Size } from './chartLayout';
import { elk } from './elk';

export interface Leaf { id: string; size: Size }
export interface Inner { id: string; label: string; leaves: Leaf[] }
export interface Link { from: string; to: string }
export interface MapArea { id: string; label: string; closed: Size | null; leaves: Leaf[]; inners: Inner[]; links: Link[] }
export interface MapGroup { name: string; label: string; areas: MapArea[] }
export interface MapInput { groups: MapGroup[]; links: Link[] }
export type AreaCache = Map<string, Promise<Laid>>;
export type LabelWidth = (label: string) => number;

const GROUP = 'group:';
const FLAT = { ...OPTIONS, ...ROOMY, 'elk.direction': 'RIGHT' };
const BARE = '[top=0,left=0,bottom=0,right=0]';
const PACKED = { 'elk.algorithm': 'rectpacking', 'elk.spacing.nodeNode': '48', 'elk.json.shapeCoords': 'ROOT' };

const leafNode = (leaf: Leaf, drawn: Map<string, Drawn>): ElkNode => {
  drawn.set(leaf.id, { kind: BOX.state, lines: [], state: null });
  return { id: leaf.id, ...leaf.size };
};
const edgesOf = (owner: string, links: Link[]): ElkExtendedEdge[] => links.map((link, i) => ({ id: `${owner}:${i}`, sources: [link.from], targets: [link.to] }));
const arrowsOf = (edges: ElkExtendedEdge[] | undefined) => (edges ?? []).flatMap((edge) => { const arrow = arrowOf(edge); return arrow ? [arrow] : []; });

async function areaLaid(area: MapArea, width: LabelWidth): Promise<Laid> {
  const drawn = new Map<string, Drawn>();
  const children = [
    ...area.leaves.map((leaf) => leafNode(leaf, drawn)),
    ...area.inners.map((inner): ElkNode => {
      drawn.set(inner.id, { kind: BOX.parent, lines: [inner.label], state: null });
      return { id: inner.id, layoutOptions: fitting(width(inner.label)), children: inner.leaves.map((leaf) => leafNode(leaf, drawn)) };
    }),
  ];
  const graph: ElkNode = { id: area.id, layoutOptions: { ...FLAT, 'elk.padding': BARE }, children, edges: edgesOf(area.id, area.links) };
  const laid = await elk().layout(graph);
  return { width: laid.width ?? 0, height: laid.height ?? 0, boxes: boxesOf(laid, drawn, []), arrows: arrowsOf(laid.edges) };
}

const keyOf = (area: MapArea) => `${area.id}\n${area.inners.map((inner) => inner.id).join('\n')}`;
function cachedArea(area: MapArea, width: LabelWidth, cache: AreaCache): Promise<Laid> {
  const key = keyOf(area);
  const known = cache.get(key);
  if (known) return known;
  const made = areaLaid(area, width);
  cache.set(key, made);
  return made;
}

const shifted = (by: Point) => (point: Point): Point => ({ x: point.x + by.x, y: point.y + by.y });
function placedInside(inner: Laid, frame: Box): { boxes: Box[]; arrows: Arrow[] } {
  const move = shifted({ x: frame.x + INSET, y: frame.y + HEAD });
  return {
    boxes: inner.boxes.map((box) => ({ ...box, ...move(box) })),
    arrows: inner.arrows.map((arrow) => ({ ...arrow, points: arrow.points.map(move) })),
  };
}

function elbowsOf(links: Link[], boxes: Box[]): Arrow[] {
  const byId = new Map(boxes.map((box) => [box.id, box]));
  return links.flatMap((link, i) => {
    const from = byId.get(link.from);
    const to = byId.get(link.to);
    if (!from || !to) return [];
    const start = { x: from.x + from.width, y: from.y + from.height / 2 };
    const end = { x: to.x, y: to.y + to.height / 2 };
    const middle = (start.x + end.x) / 2;
    return [{ id: `map:${i}`, from: link.from, to: link.to, both: false, labels: [], points: [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end] }];
  });
}

export async function layOutMap(input: MapInput, width: LabelWidth, cache: AreaCache): Promise<Laid> {
  const areas = input.groups.flatMap((group) => group.areas);
  const inside = new Map(await Promise.all(areas.filter((area) => !area.closed).map(async (area) => [area.id, await cachedArea(area, width, cache)] as const)));
  const drawn = new Map<string, Drawn>();
  const packed = inside.size > 0;
  const sizeOf = (area: MapArea): Size => {
    const laid = inside.get(area.id);
    return area.closed ?? { width: (laid?.width ?? 0) + INSET * 2, height: (laid?.height ?? 0) + HEAD + INSET };
  };
  const children = input.groups.map((group): ElkNode => {
    drawn.set(GROUP + group.name, { kind: BOX.region, lines: [group.label], state: null });
    return {
      id: GROUP + group.name, layoutOptions: { ...fitting(width(group.label)), ...(packed ? PACKED : {}) },
      children: group.areas.map((area) => { drawn.set(area.id, { kind: area.closed ? BOX.state : BOX.parent, lines: [area.label], state: null }); return { id: area.id, ...sizeOf(area) }; }),
    };
  });
  const graph: ElkNode = packed ? { id: 'map', layoutOptions: PACKED, children } : { id: 'map', layoutOptions: FLAT, children, edges: edgesOf('map', input.links) };
  const top = await elk().layout(graph);
  const boxes = boxesOf(top, drawn, []);
  const arrows = packed ? elbowsOf(input.links, boxes) : arrowsOf(top.edges);
  for (const frame of [...boxes]) {
    const laid = inside.get(frame.id);
    if (!laid) continue;
    const placed = placedInside(laid, frame);
    boxes.push(...placed.boxes);
    arrows.push(...placed.arrows);
  }
  return { width: top.width ?? 0, height: top.height ?? 0, boxes, arrows };
}
