import type { ElkNode } from 'elkjs/lib/elk-api';
import { outcomesOf } from '../../../server/src/shapes/outcomes.shared';
import { elk } from '../review/elk';
import { END, PASS, START, stepType, type Point } from '../platform/api';
import { isStage, isSticky, type FlowNode, type RouteEdge } from './Flow';
import { COLUMN, STEP_HEIGHT, STEP_WIDTH } from './flowLayout';

const HALF = 2;

const OPTIONS = {
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.layered.spacing.nodeNodeBetweenLayers': '96',
  'elk.layered.spacing.edgeNodeBetweenLayers': '28',
  'elk.spacing.nodeNode': '56',
  'elk.spacing.edgeNode': '24',
  'elk.spacing.edgeEdge': '14',
  'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER',
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
  'elk.layered.nodePlacement.bk.fixedAlignment': 'BALANCED',
  'elk.separateConnectedComponents': 'false',
};

function inRouteOrder(nodes: FlowNode[], edges: RouteEdge[]): FlowNode[] {
  const order: string[] = [START];
  const lines = [...edges].sort((a, b) => Number((b.data?.on ?? PASS) === PASS) - Number((a.data?.on ?? PASS) === PASS));
  for (let i = 0; i < order.length; i++) for (const line of lines) if (line.source === order[i] && !order.includes(line.target) && line.target !== END) order.push(line.target);
  const rank = (id: string) => (id === END ? Number.MAX_SAFE_INTEGER : order.includes(id) ? order.indexOf(id) : order.length);
  return [...nodes].sort((a, b) => rank(a.id) - rank(b.id));
}

const outsOf = (node: FlowNode): string[] => (isStage(node) ? outcomesOf(stepType(node.data.kind)?.outcomes, node.data).map((o) => o.id) : node.id === START ? [PASS] : []);

export interface HandleSpot { id?: string | null; x: number; y: number; width: number; height: number }
export type HandleSpots = (id: string) => { source: HandleSpot[] | null; target: HandleSpot[] | null } | undefined;
const centre = (spot: HandleSpot | undefined) => (spot ? { x: spot.x + spot.width / HALF, y: spot.y + spot.height / HALF } : {});

function placed(node: FlowNode, spots: HandleSpots): ElkNode {
  const bounds = spots(node.id);
  const ports = [
    ...(node.id === START ? [] : [{ id: `${node.id}>in`, ...centre(bounds?.target?.[0]), layoutOptions: { 'elk.port.side': 'WEST' } }]),
    ...outsOf(node).map((on) => ({ id: `${node.id}>${on}`, ...centre(bounds?.source?.find((spot) => spot.id === on)), layoutOptions: { 'elk.port.side': 'EAST' } })),
  ];
  const layer: Record<string, string> = node.id === START ? { 'elk.layered.layering.layerConstraint': 'FIRST' } : node.id === END ? { 'elk.layered.layering.layerConstraint': 'LAST' } : {};
  return { id: node.id, width: node.measured?.width ?? STEP_WIDTH, height: node.measured?.height ?? STEP_HEIGHT, ports, layoutOptions: { 'elk.portConstraints': bounds ? 'FIXED_POS' : 'FIXED_ORDER', ...layer } };
}

export async function tidyPlaces(all: FlowNode[], edges: RouteEdge[], spots: HandleSpots): Promise<Record<string, Point>> {
  const nodes = all.filter((n) => !isSticky(n));
  const known = new Set(nodes.map((n) => n.id));
  const graph: ElkNode = {
    id: 'pipeline', layoutOptions: OPTIONS,
    children: inRouteOrder(nodes, edges).map((node) => placed(node, spots)),
    edges: edges.filter((e) => known.has(e.source) && known.has(e.target)).map((e) => ({ id: e.id, sources: [`${e.source}>${e.data?.on ?? PASS}`], targets: [`${e.target}>in`] })),
  };
  const laid = await elk().layout(graph);
  const places: Record<string, Point> = Object.fromEntries((laid.children ?? []).map((child) => [child.id, { x: Math.round(child.x ?? 0), y: Math.round(child.y ?? 0) }]));
  const start = places[START];
  if (start && !edges.some((e) => e.target === END)) places[END] = { x: Math.max(...Object.values(places).map((p) => p.x)) + COLUMN, y: start.y };
  return places;
}
