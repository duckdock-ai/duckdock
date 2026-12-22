import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api';
import type { ChartRegion, ChartState, Statechart } from '../../../server/src/shapes/statechart.shared';
import { elk } from './elk';
import { pairedSteps } from './chartPairs';

export const BOX = { region: 'region', parent: 'parent', state: 'state', start: 'start' } as const;
export type BoxKind = (typeof BOX)[keyof typeof BOX];
export interface Box { id: string; kind: BoxKind; x: number; y: number; width: number; height: number; lines: string[]; state: ChartState | null }
export interface Point { x: number; y: number }
export interface ArrowLabel { x: number; y: number; width: number; height: number; text: string }
export interface Arrow { id: string; from: string; to: string; both: boolean; points: Point[]; labels: ArrowLabel[] }
export interface Laid { width: number; height: number; boxes: Box[]; arrows: Arrow[] }

export const STATE_FONT = '600 13px';
export const LABEL_PX = 11;
export const LABEL_FONT = `500 ${LABEL_PX}px`;
export const LINE_HEIGHT = 18;
const MAX_TEXT_WIDTH = 200;
const STATE_PAD_X = 16;
const STATE_PAD_Y = 10;
const MARK_WIDTH = 22;
const START_SIZE = 14;
const LABEL_HEIGHT = 16;
const LABEL_PAD = 8;
export const HEAD = 36;
export const INSET = 14;
const START = '·start';
const SEPARATOR = '\u0000';

export const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'DOWN',
  'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.json.shapeCoords': 'ROOT',
  'elk.json.edgeCoords': 'ROOT',
  'elk.layered.spacing.nodeNodeBetweenLayers': '34',
  'elk.layered.spacing.edgeNodeBetweenLayers': '16',
  'elk.spacing.nodeNode': '22',
  'elk.spacing.edgeNode': '14',
  'elk.spacing.edgeEdge': '10',
  'elk.spacing.edgeLabel': '4',
  'elk.edgeLabels.inline': 'true',
  'elk.layered.mergeEdges': 'true',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
};
export const ROOMY = { 'elk.layered.spacing.nodeNodeBetweenLayers': '84', 'elk.layered.spacing.edgeNodeBetweenLayers': '28', 'elk.layered.spacing.edgeEdgeBetweenLayers': '18', 'elk.spacing.nodeNode': '30', 'elk.spacing.edgeNode': '26', 'elk.spacing.edgeEdge': '18' };
const INSIDE = { 'elk.padding': `[top=${HEAD},left=${INSET},bottom=${INSET},right=${INSET}]`, 'elk.nodeLabels.placement': 'INSIDE V_TOP H_LEFT', 'elk.nodeSize.constraints': 'NODE_LABELS MINIMUM_SIZE' };

type Measure = (text: string, font: string) => number;
export function measurer(family: string): Measure {
  const context = document.createElement('canvas').getContext('2d');
  return (text, font) => {
    if (!context) return text.length * LABEL_PAD;
    context.font = `${font} ${family}`;
    return context.measureText(text).width;
  };
}

function wrap(text: string, measure: Measure): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const longer = line ? `${line} ${word}` : word;
    if (line && measure(longer, STATE_FONT) > MAX_TEXT_WIDTH) { lines.push(line); line = word; } else line = longer;
  }
  return line ? [...lines, line] : lines;
}

export interface Drawn { kind: BoxKind; lines: string[]; state: ChartState | null }
export interface Size { width: number; height: number }
interface Build { measure: Measure; drawn: Map<string, Drawn>; edges: ElkExtendedEdge[]; sized: Map<string, Size>; twoWay: Set<string> }

function leaf(state: ChartState, b: Build): ElkNode {
  const lines = wrap(state.path.at(-1) ?? '', b.measure);
  const text = Math.max(...lines.map((l) => b.measure(l, STATE_FONT)), 0);
  b.drawn.set(state.id, { kind: BOX.state, lines, state });
  const given = b.sized.get(state.id);
  if (given) return { id: state.id, ...given };
  return { id: state.id, width: Math.ceil(text) + STATE_PAD_X * 2 + state.marks.length * MARK_WIDTH, height: lines.length * LINE_HEIGHT + STATE_PAD_Y * 2 };
}

interface Label { text: string; width: number; height: number }
export const fitting = (labelWidth: number) => ({ ...INSIDE, 'elk.nodeSize.minimum': `(${Math.ceil(labelWidth) + HEAD},${HEAD})` });
const framed = (label: Label, b: Build) => (b.sized.size ? { layoutOptions: fitting(label.width) } : { layoutOptions: INSIDE, labels: [label] });

function nest(owner: string, states: ChartState[], depth: number, b: Build): ElkNode[] {
  const out: ElkNode[] = [];
  const groups = new Map<string, ChartState[]>();
  for (const state of states) {
    const name = state.path[depth];
    if (state.path.length - 1 <= depth || name === undefined) {
      if (state.start) {
        const id = `${state.id}${START}`;
        b.drawn.set(id, { kind: BOX.start, lines: [], state: null });
        out.push({ id, width: START_SIZE, height: START_SIZE });
        b.edges.push({ id: `${id}→`, sources: [id], targets: [state.id] });
      }
      out.push(leaf(state, b));
      continue;
    }
    groups.set(name, [...(groups.get(name) ?? []), state]);
  }
  for (const [name, inside] of groups) {
    const id = `${owner}${SEPARATOR}${name}`;
    b.drawn.set(id, { kind: BOX.parent, lines: [name], state: null });
    const label = { text: name, width: b.measure(name, STATE_FONT), height: LINE_HEIGHT };
    out.push({ id, ...framed(label, b), children: nest(id, inside, depth + 1, b) });
  }
  return out;
}

const LABEL_AT = { head: 'HEAD', tail: 'TAIL', middle: 'CENTER' } as const;
function edgeLabel(text: string, at: keyof typeof LABEL_AT, b: Build) {
  return text ? [{ text, width: Math.ceil(b.measure(text, LABEL_FONT)) + LABEL_PAD, height: LABEL_HEIGHT, layoutOptions: { 'elk.edgeLabels.placement': LABEL_AT[at] } }] : [];
}

function regionNode(region: ChartRegion, index: number, alone: boolean, b: Build): ElkNode[] {
  pairedSteps(region.steps).forEach((step, i) => {
    const id = `${index}:${i}`;
    if (step.both) b.twoWay.add(id);
    b.edges.push({ id, sources: [step.from], targets: [step.to], labels: [...edgeLabel(step.head, 'head', b), ...edgeLabel(step.tail, 'tail', b), ...edgeLabel(step.middle, 'middle', b)] });
  });
  const id = `region${index}`;
  if (alone && !region.name) return nest(id, region.states, 0, b);
  b.drawn.set(id, { kind: BOX.region, lines: [region.name], state: null });
  const label = { text: region.name, width: b.measure(region.name, STATE_FONT) + INSET, height: LINE_HEIGHT };
  return [{ id, ...framed(label, b), children: nest(id, region.states, 0, b) }];
}

export function boxesOf(node: ElkNode, drawn: Map<string, Drawn>, out: Box[]): Box[] {
  for (const child of node.children ?? []) {
    const known = drawn.get(child.id);
    if (known) out.push({ id: child.id, ...known, x: child.x ?? 0, y: child.y ?? 0, width: child.width ?? 0, height: child.height ?? 0 });
    boxesOf(child, drawn, out);
  }
  return out;
}

const ONE_WAY: ReadonlySet<string> = new Set();
export function arrowOf(edge: ElkExtendedEdge, twoWay = ONE_WAY): Arrow | null {
  const section = edge.sections?.[0];
  const [from] = edge.sources;
  const [to] = edge.targets;
  if (!section || from === undefined || to === undefined) return null;
  return {
    id: edge.id, from, to, both: twoWay.has(edge.id),
    points: [section.startPoint, ...(section.bendPoints ?? []), section.endPoint],
    labels: (edge.labels ?? []).flatMap((label) => (label.text ? [{ x: label.x ?? 0, y: label.y ?? 0, width: label.width ?? 0, height: label.height ?? 0, text: label.text }] : [])),
  };
}

export const FLOW = { down: 'DOWN', right: 'RIGHT' } as const;
export type Flow = (typeof FLOW)[keyof typeof FLOW];
export const SEPARATE_ARROWS = { 'elk.layered.mergeEdges': 'false', 'elk.edgeLabels.inline': 'false' };
export async function layOut(chart: Statechart, family: string, flow: Flow, sized: Map<string, Size> = new Map(), own: Record<string, string> = {}): Promise<Laid> {
  const b: Build = { measure: measurer(family), drawn: new Map(), edges: [], sized, twoWay: new Set() };
  const alone = chart.regions.length === 1 && flow === FLOW.down;
  const children = chart.regions.flatMap((region, i) => regionNode(region, i, alone, b));
  const graph: ElkNode = { id: 'root', layoutOptions: { ...OPTIONS, ...(sized.size ? ROOMY : {}), ...own, 'elk.direction': flow }, children, edges: b.edges };
  const laid = await elk().layout(graph);
  const arrows: Arrow[] = [];
  for (const edge of laid.edges ?? []) { const arrow = arrowOf(edge, b.twoWay); if (arrow) arrows.push(arrow); }
  return { width: laid.width ?? 0, height: laid.height ?? 0, boxes: boxesOf(laid, b.drawn, []), arrows };
}
