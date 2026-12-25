import { MarkerType, type Edge, type Node } from '@xyflow/react';
import { depthOf, liesIn, type Diagram, type DiagramItem, type DiagramLink, type DiagramOp, type ItemKind, type Shape } from '../../../server/src/knowledge/diagram.shared';
import { groupHeads, sidesAround, sizeOf, type Frame, type Places, type Point } from './diagramLayout';
import type { Drawn } from './useDiagram';

export type DiagramNode = Node<{ item: DiagramItem; marks: number[] }, 'item' | 'frame' | 'entry'>;
export type LinkEdge = Edge<{ link: DiagramLink; met: boolean; around: Frame[] }, 'link'>;

const NEW_ID_CHARS = 6;
const RADIX = 36;
const HALF = 2;
const NODE_TYPE: Record<ItemKind, DiagramNode['type']> = { block: 'item', note: 'item', group: 'frame', entry: 'entry' };

export const freshId = (kind: ItemKind) => `${kind.charAt(0)}${Math.random().toString(RADIX).slice(HALF, HALF + NEW_ID_CHARS)}`;
export const edgeId = (l: Pick<DiagramLink, 'from' | 'to'>) => `${l.from} ${l.to}`;

export const boxOf = ({ diagram, places, frames }: Drawn, id: string): Frame | undefined => {
  const frame = frames.get(id);
  if (frame) return frame;
  const item = diagram.items.find((i) => i.id === id);
  const at = places[id];
  return item && at ? { x: at.x, y: at.y, ...sizeOf(item, at) } : undefined;
};

export function nodesOf(drawn: Drawn, editable: boolean): DiagramNode[] {
  const { diagram, frames } = drawn;
  const marksOf = (id: string) => diagram.marks.filter((k) => k.items.includes(id)).map((k) => k.n);
  const nodes = diagram.items.map((item): DiagramNode & { depth: number } => {
    const box = boxOf(drawn, item.id) ?? { x: 0, y: 0, ...sizeOf(item) };
    const parent = item.group ? frames.get(item.group) : undefined;
    const framed = item.kind === 'group';
    return {
      id: item.id, type: NODE_TYPE[item.kind], data: { item, marks: marksOf(item.id) }, draggable: editable, connectable: editable,
      depth: depthOf(diagram, item.id) + (framed ? 0 : diagram.items.length),
      style: framed ? { width: box.w, height: box.h } : { width: box.w, minHeight: box.h },
      position: parent ? { x: box.x - parent.x, y: box.y - parent.y } : { x: box.x, y: box.y }, ...(parent && item.group ? { parentId: item.group } : {}),
    };
  });
  return nodes.sort((a, b) => a.depth - b.depth).map(({ depth: _depth, ...node }) => node);
}

const sameEnd = (diagram: Diagram, a: string, b: string) => liesIn(diagram, a, b) || liesIn(diagram, b, a);
function handlesOf(drawn: Drawn, link: DiagramLink) {
  const { diagram } = drawn;
  const from = boxOf(drawn, link.from);
  const to = boxOf(drawn, link.to);
  const others = diagram.items.filter((i) => i.kind !== 'group' && !liesIn(diagram, i.id, link.from) && !liesIn(diagram, i.id, link.to)).flatMap((i) => boxOf(drawn, i.id) ?? []);
  const sides = from && to ? sidesAround(from, to, others) : { out: 'right', into: 'left' };
  return { sourceHandle: sides.out, targetHandle: sides.into };
}
const boxesOf = (drawn: Drawn): Frame[] => [...drawn.diagram.items.filter((i) => i.kind !== 'group').flatMap((i) => boxOf(drawn, i.id) ?? []), ...groupHeads(drawn.frames.values())];
export function edgesOf(drawn: Drawn, editable: boolean): LinkEdge[] {
  const around = boxesOf(drawn);
  return drawn.diagram.links.map((link) => ({
    id: edgeId(link), type: 'link', source: link.from, target: link.to, ...handlesOf(drawn, link), reconnectable: editable,
    data: { link, met: drawn.diagram.links.some((l) => sameEnd(drawn.diagram, l.from, link.to) && sameEnd(drawn.diagram, l.to, link.from)), around },
    markerEnd: { type: MarkerType.ArrowClosed }, className: link.tone ? `dg-link tone-${link.tone}` : 'dg-link', zIndex: 1,
  }));
}

const within = (p: Point, f: Frame) => p.x >= f.x && p.x <= f.x + f.w && p.y >= f.y && p.y <= f.y + f.h;
const inside = (diagram: Diagram, group: string): DiagramItem[] => diagram.items.filter((i) => i.group === group).flatMap((i) => [i, ...inside(diagram, i.id)]);
const withInside = (diagram: Diagram, ids: string[]) => new Set(ids.flatMap((id) => [id, ...inside(diagram, id).map((i) => i.id)]));
const topsOf = (diagram: Diagram, ids: string[]) => ids.filter((id) => !ids.some((other) => other !== id && liesIn(diagram, id, other)));

export function groupAt({ diagram, frames }: Drawn, at: Point, except: Set<string> = new Set()): string | undefined {
  return [...frames].filter(([id, f]) => !except.has(id) && within(at, f)).sort(([a], [b]) => depthOf(diagram, b) - depthOf(diagram, a))[0]?.[0];
}

export function dropsOf(drawn: Drawn, nodes: DiagramNode[]): { ops: DiagramOp[]; places: Places } {
  const { diagram, places, frames } = drawn;
  const moving = withInside(diagram, nodes.map((n) => n.id));
  const ops: DiagramOp[] = [];
  const next: Places = {};
  for (const node of nodes.filter((n) => topsOf(diagram, nodes.map((m) => m.id)).includes(n.id))) {
    const { item } = node.data;
    const parent = node.parentId ? frames.get(node.parentId) : undefined;
    const at = { x: node.position.x + (parent?.x ?? 0), y: node.position.y + (parent?.y ?? 0) };
    const was = boxOf(drawn, item.id) ?? { ...at, ...sizeOf(item) };
    const into = groupAt(drawn, { x: at.x + was.w / HALF, y: at.y + was.h / HALF }, moving);
    if (into !== item.group) ops.push({ op: 'change', id: item.id, group: into ?? null });
    next[item.id] = { ...places[item.id], ...at };
    for (const child of inside(diagram, item.id)) { const old = places[child.id]; if (old) next[child.id] = { ...old, x: old.x + at.x - was.x, y: old.y + at.y - was.y }; }
  }
  return { ops, places: next };
}

export interface Cut { items: DiagramItem[]; links: DiagramLink[]; places: Places }
export function cutOf({ diagram, places }: Drawn, ids: string[]): Cut {
  const taken = withInside(diagram, ids);
  const items = diagram.items.filter((i) => taken.has(i.id)).sort((a, b) => depthOf(diagram, a.id) - depthOf(diagram, b.id));
  return { items, links: diagram.links.filter((l) => taken.has(l.from) && taken.has(l.to)), places: Object.fromEntries(items.flatMap((i) => { const at = places[i.id]; return at ? [[i.id, at]] : []; })) };
}

export function pasteOps(cut: Cut, diagram: Diagram, shift: Point): { ops: DiagramOp[]; places: Places; ids: string[] } {
  const fresh = new Map(cut.items.map((i) => [i.id, freshId(i.kind)]));
  const named = (id: string) => fresh.get(id) ?? id;
  const kept = (group: string | undefined) => (group && (fresh.has(group) || diagram.items.some((i) => i.id === group && i.kind === 'group')) ? { group: named(group) } : {});
  const ops: DiagramOp[] = [
    ...cut.items.map((i): DiagramOp => ({ op: 'add', kind: i.kind, id: named(i.id), ...(i.title ? { title: i.title } : {}), ...(i.tone ? { tone: i.tone } : {}), ...(i.shape ? { shape: i.shape } : {}), ...kept(i.group) })),
    ...cut.links.map((l): DiagramOp => ({ op: 'link', from: named(l.from), to: named(l.to), label: l.label, ...(l.tone ? { tone: l.tone } : {}) })),
  ];
  const places = Object.fromEntries(Object.entries(cut.places).map(([id, at]) => [named(id), { ...at, x: at.x + shift.x, y: at.y + shift.y }]));
  return { ops, places, ids: cut.items.filter((i) => !i.group || !fresh.has(i.group)).map((i) => named(i.id)) };
}

export function groupOps(diagram: Diagram, ids: string[], title: string): { ops: DiagramOp[]; id: string } {
  const tops = topsOf(diagram, ids);
  const homes = new Set(tops.map((id) => diagram.items.find((i) => i.id === id)?.group));
  const home = homes.size === 1 ? [...homes][0] : undefined;
  const id = freshId('group');
  return { id, ops: [{ op: 'add', kind: 'group', id, title, ...(home ? { group: home } : {}) }, ...tops.map((top): DiagramOp => ({ op: 'change', id: top, group: id }))] };
}

export function removeOps(items: string[], links: Pick<DiagramLink, 'from' | 'to'>[]): DiagramOp[] {
  const gone = new Set(items);
  return [...links.filter((l) => !gone.has(l.from) && !gone.has(l.to)).map((l): DiagramOp => ({ op: 'unlink', from: l.from, to: l.to })), ...items.map((id): DiagramOp => ({ op: 'remove', id }))];
}

export interface Tool { kind: ItemKind; shape?: Shape }
export const TOOL_KEYS: { combo: string; tool: Tool }[] = [
  { combo: 'r', tool: { kind: 'block' } }, { combo: 'o', tool: { kind: 'block', shape: 'ellipse' } }, { combo: 'd', tool: { kind: 'block', shape: 'diamond' } }, { combo: 't', tool: { kind: 'block', shape: 'text' } },
  { combo: 'n', tool: { kind: 'note' } }, { combo: 'f', tool: { kind: 'group' } }, { combo: 'e', tool: { kind: 'entry' } },
];
export const SELECT_KEY = 'v';

const lineUps = (f: Frame): { xs: number[]; ys: number[] } => ({ xs: [f.x, f.x + f.w / HALF, f.x + f.w], ys: [f.y, f.y + f.h / HALF, f.y + f.h] });
export interface Guides { xs: number[]; ys: number[] }
export const NO_GUIDES: Guides = { xs: [], ys: [] };
const PULL = 7;
const pullTo = (mine: number[], theirs: number[]): number => mine.flatMap((v) => theirs.map((o) => o - v)).filter((d) => Math.abs(d) <= PULL).sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? 0;
const meeting = (mine: number[], theirs: number[], by: number): number[] => [...new Set(mine.map((v) => v + by).filter((v) => theirs.some((o) => Math.abs(o - v) < 1)))];
export function linedUp(drawn: Drawn, node: Pick<DiagramNode, 'id' | 'position' | 'parentId'>): { position: Point; guides: Guides } {
  const box = boxOf(drawn, node.id);
  if (!box) return { position: node.position, guides: NO_GUIDES };
  const parent = node.parentId ? drawn.frames.get(node.parentId) : undefined;
  const own = withInside(drawn.diagram, [node.id]);
  const others = drawn.diagram.items.filter((i) => !own.has(i.id) && !liesIn(drawn.diagram, node.id, i.id)).flatMap((i) => boxOf(drawn, i.id) ?? []).map(lineUps);
  const theirs = { xs: others.flatMap((o) => o.xs), ys: others.flatMap((o) => o.ys) };
  const mine = lineUps({ ...box, x: node.position.x + (parent?.x ?? 0), y: node.position.y + (parent?.y ?? 0) });
  const by = { x: pullTo(mine.xs, theirs.xs), y: pullTo(mine.ys, theirs.ys) };
  return { position: { x: node.position.x + by.x, y: node.position.y + by.y }, guides: { xs: meeting(mine.xs, theirs.xs, by.x), ys: meeting(mine.ys, theirs.ys, by.y) } };
}

export type Act = 'undo' | 'redo' | 'duplicate' | 'copy' | 'paste' | 'all' | 'group' | 'rename' | 'next' | 'remove' | 'fit' | 'leave';
export const SHORTCUTS: { combo: string; act: Act; reads?: true }[] = [
  { combo: 'mod+z', act: 'undo' }, { combo: 'mod+shift+z', act: 'redo' }, { combo: 'enter', act: 'rename' }, { combo: 'f2', act: 'rename' }, { combo: 'tab', act: 'next' },
  { combo: 'mod+d', act: 'duplicate' }, { combo: 'mod+c', act: 'copy', reads: true }, { combo: 'mod+v', act: 'paste' }, { combo: 'mod+g', act: 'group' }, { combo: 'mod+a', act: 'all', reads: true },
  { combo: 'backspace', act: 'remove' }, { combo: 'delete', act: 'remove' }, { combo: '1', act: 'fit', reads: true }, { combo: 'escape', act: 'leave', reads: true },
];
const LETTER = 'Key';
export function comboOf(e: { key: string; code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }): string {
  const key = e.code.startsWith(LETTER) ? e.code.slice(LETTER.length) : e.key;
  return `${e.metaKey || e.ctrlKey ? 'mod+' : ''}${e.shiftKey ? 'shift+' : ''}${key.toLowerCase()}`;
}
const KEY_NAMES: Record<string, [mac: string, other: string]> = { mod: ['⌘', 'Ctrl'], shift: ['⇧', 'Shift'], enter: ['↵', 'Enter'], backspace: ['⌫', 'Backspace'], delete: ['Del', 'Del'], escape: ['Esc', 'Esc'], tab: ['Tab', 'Tab'] };
export const shownCombo = (combo: string, mac: boolean) => combo.split('+').map((part) => KEY_NAMES[part]?.[mac ? 0 : 1] ?? part.toUpperCase()).join(mac ? ' ' : '+');
