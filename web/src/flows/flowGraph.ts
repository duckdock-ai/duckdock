import { outcomesOf } from '../../../server/src/shapes/outcomes.shared';
import { byAgent } from '../../../server/src/shapes/performers.shared';
import { routeLayers as layersOf } from '../../../server/src/shapes/pipeline.shared';
import { END, PASS, START, stepType, type Point, type StageKind } from '../platform/api';
import { COLUMN, GRID, ROW, STEP_HEIGHT, STEP_WIDTH } from './flowLayout';
import { shiftedRoute } from './flowLines';
import { flowEdge, isStage, type FlowNode, type RouteEdge, type StageData, type StageNode } from './Flow';

export interface Diagram { nodes: FlowNode[]; edges: RouteEdge[] }
export const STEP_ID_CHARS = 8;
const HALF = 2;

const passFrom = (edges: RouteEdge[], id: string) => edges.find((e) => e.source === id && e.data?.on === PASS)?.target;
export const stageIn = (nodes: FlowNode[], id: string) => nodes.find((n): n is StageNode => n.id === id && isStage(n));

export const routeLayers = (edges: RouteEdge[]): string[][] => layersOf(edges.map((e) => ({ from: e.source, to: e.target, on: e.data?.on ?? '' })));

export const routeOrder = (edges: RouteEdge[]): string[] => routeLayers(edges).flat();

export function earlierThan(edges: RouteEdge[], id: string): string[] {
  const seen: string[] = [];
  for (let wave = [id]; wave.length;) {
    const before = edges.filter((e) => wave.includes(e.target) && e.source !== START && e.source !== id && !seen.includes(e.source)).map((e) => e.source);
    wave = [...new Set(before)];
    seen.push(...wave);
  }
  const order = routeOrder(edges);
  return seen.sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

export function withLink(edges: RouteEdge[], source: string, target: string | null, on: string): RouteEdge[] {
  const kept = edges.filter((e) => !(e.source === source && (e.sourceHandle ?? PASS) === on));
  return target ? [...kept, flowEdge(source, target, on)] : kept;
}

export function withAddedLine(edges: RouteEdge[], source: string, target: string, on: string): RouteEdge[] {
  const made = flowEdge(source, target, on);
  return edges.some((e) => e.id === made.id) ? edges : [...edges, made];
}

export const withLineMoved = (edges: RouteEdge[], line: RouteEdge, to: { source: string; target: string; on: string }): RouteEdge[] => withAddedLine(edges.filter((e) => e.id !== line.id), to.source, to.target, to.on);

const isAuthor = (nodes: FlowNode[], id: string) => { const type = stepType(stageIn(nodes, id)?.data.kind ?? ''); return byAgent(type) && !type?.read_only; };

function authorFrom(nodes: FlowNode[], edges: RouteEdge[], id: string): string | undefined {
  const seen = new Set<string>();
  for (let wave = [id]; wave.length;) {
    const found = wave.find((at) => isAuthor(nodes, at));
    if (found) return found;
    wave.forEach((at) => seen.add(at));
    wave = [...new Set(edges.filter((e) => wave.includes(e.target) && !seen.has(e.source)).map((e) => e.source))];
  }
  return undefined;
}

const hits = (n: FlowNode, at: Point) => n.type !== 'sticky' && n.position.x < at.x + STEP_WIDTH && at.x < n.position.x + (n.measured?.width ?? STEP_WIDTH) && n.position.y < at.y + STEP_HEIGHT && at.y < n.position.y + (n.measured?.height ?? STEP_HEIGHT);
const overlaps = (nodes: FlowNode[], at: Point) => nodes.some((n) => hits(n, at));
export function freeSpot(nodes: FlowNode[], at: Point): Point {
  let spot = { x: Math.round(at.x / GRID) * GRID, y: Math.round(at.y) };
  while (overlaps(nodes, spot)) spot = { ...spot, y: spot.y + ROW };
  return spot;
}

export function clearedFor(nodes: FlowNode[], at: Point): FlowNode[] {
  const inTheWay = nodes.filter((n) => hits(n, at));
  if (!inTheWay.length || inTheWay.some((n) => n.id !== END)) return nodes;
  return nodes.map((n) => (n.id === END ? { ...n, position: { ...n.position, x: at.x + COLUMN } } : n));
}

export interface StepPlace { kind: StageKind; name: string; settings?: Record<string, string> | undefined; at: Point; from?: { source: string; on: string }; into?: string }
export function withStepAt(d: Diagram, place: StepPlace): Diagram {
  const edges = d.edges;
  const nodes = clearedFor(d.nodes, place.at);
  const id = crypto.randomUUID().slice(0, STEP_ID_CHARS);
  const step: StageNode = { id, type: 'stage', position: place.at, data: { name: place.name, kind: place.kind, agent_id: '', ...(place.settings ? { settings: place.settings } : {}) }, selected: true };
  const author = place.from ? authorFrom(nodes, edges, place.from.source) : undefined;
  const first = passFrom(edges, START);
  const sides = (stepType(place.kind)?.outcomes ?? []).filter((o) => o.id !== PASS).flatMap((o) => {
    const to = o.to === 'author' ? author : o.to === 'start' ? first : undefined;
    return to ? [flowEdge(id, to, o.id)] : [];
  });
  const linked = place.from ? withAddedLine(edges, place.from.source, id, place.from.on) : edges;
  return { nodes: [...nodes.map((n) => ({ ...n, selected: false })), step], edges: [...linked, ...(place.into ? [flowEdge(id, place.into, PASS)] : []), ...sides] };
}

export function withStepOn(d: Diagram, edgeId: string, step: Pick<StepPlace, 'kind' | 'name' | 'settings'>): Diagram {
  const line = d.edges.find((e) => e.id === edgeId);
  const from = d.nodes.find((n) => n.id === line?.source);
  const to = d.nodes.find((n) => n.id === line?.target);
  if (!line || !from || !to) return d;
  const forward = to.position.x > from.position.x;
  const at = forward ? { x: from.position.x + COLUMN, y: from.position.y } : { x: Math.round((from.position.x + to.position.x) / HALF), y: Math.max(from.position.y, to.position.y) + ROW };
  const crowded = forward && to.position.x < at.x + COLUMN;
  const nodes = crowded ? d.nodes.map((n) => (n.position.x >= at.x && n.id !== from.id ? { ...n, position: { ...n.position, x: n.position.x + COLUMN } } : n)) : d.nodes;
  return withStepAt({ nodes, edges: d.edges }, { ...step, at: forward ? at : freeSpot(nodes, at), from: { source: line.source, on: line.data?.on ?? PASS }, into: line.target });
}

export function withoutStep({ nodes, edges }: Diagram, id: string): Diagram {
  const next = passFrom(edges, id);
  const into = edges.filter((e) => e.target === id && e.data?.on === PASS).map((e) => e.source);
  const kept = edges.filter((e) => e.source !== id && e.target !== id);
  return { edges: [...kept, ...(next ? into.filter((source) => source !== next).map((source) => flowEdge(source, next, PASS)) : [])], nodes: nodes.filter((n) => n.id !== id) };
}

export function withPatch({ nodes, edges }: Diagram, id: string, patch: Partial<StageData>): Diagram {
  const type = patch.kind ? stepType(patch.kind) : undefined;
  const data = type && !byAgent(type) ? { ...patch, agent_id: '', skills: [] } : patch;
  const was = nodes.find((n): n is StageNode => n.id === id && isStage(n));
  const next = { ...was?.data, ...data };
  const outcomes = outcomesOf(stepType(next.kind ?? '')?.outcomes, next);
  return {
    nodes: nodes.map((n) => (n.id === id && isStage(n) ? { ...n, data: { ...n.data, ...data } } : n)),
    edges: was ? edges.filter((e) => e.source !== id || outcomes.some((o) => o.id === (e.data?.on ?? PASS))) : edges,
  };
}

export interface Frame { diagram: Diagram; touched: string[]; what: 'removed' | 'added' | 'changed' | 'linked'; name: string }
export interface Replay { frames: Frame[]; added: number; changed: number; removed: number }

const sameData = (a: FlowNode, b: FlowNode) => JSON.stringify(a.data) === JSON.stringify(b.data);

export function replay(from: Diagram, to: Diagram): Replay {
  const before = new Map(from.nodes.map((n) => [n.id, n]));
  const after = new Set(to.nodes.map((n) => n.id));
  const lines = new Set(to.edges.map((e) => e.id));
  let nodes: FlowNode[] = to.nodes.flatMap((n) => { const old = before.get(n.id); return old ? [{ ...old, position: n.position }] : []; });
  let edges = from.edges.filter((e) => lines.has(e.id));
  const frames: Frame[] = [];
  const removed = from.nodes.filter((n) => !after.has(n.id)).length;
  if (removed || edges.length < from.edges.length) frames.push({ diagram: { nodes, edges }, touched: [], what: 'removed', name: '' });
  const connect = (touched: string[], name: string) => {
    const here = new Set(nodes.map((n) => n.id));
    const have = new Set(edges.map((e) => e.id));
    const fresh = to.edges.filter((e) => !have.has(e.id) && here.has(e.source) && here.has(e.target));
    if (!fresh.length) return;
    edges = [...edges, ...fresh];
    frames.push({ diagram: { nodes, edges }, touched, what: 'linked', name });
  };
  let added = 0;
  let changed = 0;
  for (const node of to.nodes.filter(isStage)) {
    const old = before.get(node.id);
    if (old && sameData(old, node)) continue;
    if (old) changed += 1; else added += 1;
    nodes = old ? nodes.map((n) => (n.id === node.id ? node : n)) : [...nodes, node];
    frames.push({ diagram: { nodes, edges }, touched: [node.id], what: old ? 'changed' : 'added', name: node.data.name });
    connect([node.id], node.data.name);
  }
  connect([], '');
  return { frames, added, changed, removed };
}

export interface FlowChanges { added: StageNode[]; changed: { step: StageNode; fields: string[] }[]; removed: StageNode[]; linesAdded: RouteEdge[]; linesRemoved: RouteEdge[]; linesMoved: RouteEdge[] }
const differing = (a: object, b: object) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => JSON.stringify(Reflect.get(a, key)) !== JSON.stringify(Reflect.get(b, key)));
export function changesOf(from: Diagram, to: Diagram): FlowChanges {
  const { frames } = replay(from, to);
  const touched = (what: Frame['what']) => frames.filter((f) => f.what === what).flatMap((f) => f.touched).flatMap((id) => stageIn(to.nodes, id) ?? []);
  const was = new Map(from.edges.map((e) => [e.id, e]));
  const now = new Set(to.edges.map((e) => e.id));
  return {
    added: touched('added'),
    changed: touched('changed').map((step) => ({ step, fields: differing(stageIn(from.nodes, step.id)?.data ?? {}, step.data) })),
    removed: from.nodes.filter((n): n is StageNode => isStage(n) && !to.nodes.some((m) => m.id === n.id)),
    linesAdded: to.edges.filter((e) => !was.has(e.id)),
    linesRemoved: from.edges.filter((e) => !now.has(e.id)),
    linesMoved: to.edges.filter((e) => { const old = was.get(e.id); return !!old && old.target !== e.target; }),
  };
}

export function withPasted({ nodes, edges }: Diagram, clip: Diagram, shift: Point): Diagram {
  const ids = new Map(clip.nodes.filter(isStage).map((n) => [n.id, crypto.randomUUID().slice(0, STEP_ID_CHARS)]));
  const pasted = clip.nodes.flatMap((n): StageNode[] => { const id = ids.get(n.id); return id && isStage(n) ? [{ ...n, id, selected: true, position: { x: n.position.x + shift.x, y: n.position.y + shift.y } }] : []; });
  const lines = clip.edges.flatMap((e) => {
    const [source, target] = [ids.get(e.source), ids.get(e.target)];
    return source && target ? [flowEdge(source, target, e.data?.on ?? PASS, e.data?.bends ? shiftedRoute(e.data.bends, shift) : undefined)] : [];
  });
  return { nodes: [...nodes.map((n) => ({ ...n, selected: false })), ...pasted], edges: [...edges, ...lines] };
}
