import { isNode } from '../../../server/src/platform/jsonish.shared';
import type { PipelineEdge, PipelineGraph, Point, Stage } from '../platform/api';
import { fromFlow, isStage, toFlow } from './Flow';
import type { Diagram } from './flowGraph';

const CLIP_MARK = 'duckdock-steps';

const isText = (value: unknown): value is string => typeof value === 'string';
const isPoint = (value: unknown): value is Point => isNode(value) && typeof value.x === 'number' && typeof value.y === 'number';
const isClipStage = (value: unknown): value is Stage => isNode(value) && isText(value.id) && isText(value.name) && isText(value.kind) && isText(value.agent_id);
const isClipEdge = (value: unknown): value is PipelineEdge => isNode(value) && isText(value.from) && isText(value.to) && isText(value.on);
const isRoute = (value: unknown): value is number[] => Array.isArray(value) && value.every((n) => typeof n === 'number');

export function clipText({ nodes, edges }: Diagram): string | null {
  const picked = nodes.filter((n) => isStage(n) && n.selected);
  if (!picked.length) return null;
  const ids = new Set(picked.map((n) => n.id));
  return JSON.stringify({ mark: CLIP_MARK, ...fromFlow(picked, edges.filter((e) => ids.has(e.source) && ids.has(e.target))) });
}

function graphOf(raw: unknown): PipelineGraph | null {
  if (!isNode(raw) || raw.mark !== CLIP_MARK || !Array.isArray(raw.stages) || !Array.isArray(raw.edges) || !isNode(raw.layout)) return null;
  const { steps, bends } = raw.layout;
  if (!isNode(steps) || !isNode(bends)) return null;
  return {
    stages: raw.stages.filter(isClipStage),
    edges: raw.edges.filter(isClipEdge),
    layout: {
      steps: Object.fromEntries(Object.entries(steps).flatMap(([id, at]) => (isPoint(at) ? [[id, at]] : []))),
      bends: Object.fromEntries(Object.entries(bends).flatMap(([id, route]) => (isRoute(route) ? [[id, route]] : []))),
    },
  };
}

export function clipOf(text: string): Diagram | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  const graph = graphOf(raw);
  if (!graph?.stages.length) return null;
  const drawn = toFlow(graph);
  return { nodes: drawn.nodes.filter(isStage), edges: drawn.edges };
}
