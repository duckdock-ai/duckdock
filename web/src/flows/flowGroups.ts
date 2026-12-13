import { NodeChangeset, type NodeChange } from '@xyflow/react';
import { groupProblem, type GroupProblem } from '../../../server/src/shapes/stepGroups.shared';
import type { PipelineGraph, StepGroup } from '../platform/api';
import { isGroup, isStage, type FlowNode, type MarkTone, type RouteEdge, type StepMark } from './Flow';
import { frameOf, GROUP, membersBox, throughEdge, type GroupMark } from './FlowGroup';

function hiddenMembers(nodes: FlowNode[], expanded: ReadonlySet<string>): Map<string, string> {
  const hidden = new Map<string, string>();
  for (const group of nodes.filter(isGroup)) {
    if (expanded.has(group.id)) continue;
    for (const step of group.data.steps) hidden.set(step, group.id);
  }
  return hidden;
}

const WORST_FIRST: MarkTone[] = ['waiting', 'running', 'failed', 'unpinned', 'outdated'];
const SPEAKS_FOR_ALL: MarkTone[] = ['passed', 'pinned', 'skipped'];
function groupMark(steps: string[], marks: Record<string, StepMark>): GroupMark | undefined {
  const shown = steps.flatMap((id) => marks[id] ?? []);
  const worst = WORST_FIRST.map((tone) => shown.find((m) => m.tone === tone)).find(Boolean);
  if (worst) return { tone: worst.tone, label: worst.label };
  const passed = shown.length === steps.length && shown.every((m) => SPEAKS_FOR_ALL.includes(m.tone)) ? shown.find((m) => m.tone === 'passed') : undefined;
  return passed ? { tone: passed.tone, label: passed.label } : undefined;
}

function shownNodes(nodes: FlowNode[], expanded: ReadonlySet<string>, hidden: Map<string, string>, marks: Record<string, StepMark>): FlowNode[] {
  const stages = new Map(nodes.filter(isStage).map((n) => [n.id, n]));
  return nodes.map((n): FlowNode => {
    if (!isGroup(n)) return hidden.has(n.id) ? { ...n, hidden: true, selected: false } : n;
    const box = membersBox(n.data.steps.flatMap((id) => stages.get(id) ?? []));
    if (!box) return { ...n, hidden: true };
    const open = expanded.has(n.id);
    const mark = open ? undefined : groupMark(n.data.steps, marks);
    return { ...n, ...frameOf(box, !open), hidden: false, zIndex: open ? GROUP.behind : GROUP.chip, data: { name: n.data.name, ...(n.data.description ? { description: n.data.description } : {}), steps: n.data.steps, ...(mark ? { mark } : {}) } };
  });
}

function shownEdges(edges: RouteEdge[], hidden: Map<string, string>): RouteEdge[] {
  if (!hidden.size) return edges;
  const kept = new Map<string, RouteEdge>();
  for (const e of edges) {
    const from = hidden.get(e.source);
    const to = hidden.get(e.target);
    if (from && from === to) continue;
    if (!from && !to) { kept.set(e.id, e); continue; }
    const line = throughEdge(from ?? e.source, from ? GROUP.out : e.sourceHandle ?? e.data?.on ?? '', to ?? e.target, to ? GROUP.in : null, e.data?.on ?? '');
    if (!kept.has(line.id)) kept.set(line.id, line);
  }
  return [...kept.values()];
}

export function groupedView(nodes: FlowNode[], edges: RouteEdge[], expanded: ReadonlySet<string>, marks: Record<string, StepMark> = {}): { nodes: FlowNode[]; edges: RouteEdge[] } {
  const hidden = hiddenMembers(nodes, expanded);
  return { nodes: shownNodes(nodes, expanded, hidden, marks), edges: shownEdges(edges, hidden) };
}

export function withMembersMoved(given: NodeChangeset<FlowNode>, shown: FlowNode[]): NodeChangeset<FlowNode> {
  const changes = given.toArray();
  const moving = new Set(changes.flatMap((c) => (c.type === 'position' ? [c.id] : [])));
  const byId = new Map(shown.map((n) => [n.id, n]));
  return new NodeChangeset<FlowNode>(changes.flatMap((c): NodeChange<FlowNode>[] => {
    const frame = c.type === 'position' ? byId.get(c.id) : undefined;
    if (c.type !== 'position' || !frame || !isGroup(frame)) return [c];
    if (!c.position) return [];
    const by = { x: c.position.x - frame.position.x, y: c.position.y - frame.position.y };
    return frame.data.steps.flatMap((id): NodeChange<FlowNode>[] => {
      const member = byId.get(id);
      if (!member || moving.has(id) || (!by.x && !by.y)) return [];
      return [{ type: 'position', id, position: { x: member.position.x + by.x, y: member.position.y + by.y }, ...(c.dragging === undefined ? {} : { dragging: c.dragging }) }];
    });
  }));
}

const linesOf = (graph: Pick<PipelineGraph, 'edges'>) => graph.edges.map((e) => ({ from: e.from, to: e.to }));
export function problemOfGroup(graph: PipelineGraph, steps: string[], skip?: string): GroupProblem | null {
  const others = Object.entries(graph.layout.groups ?? {}).filter(([id]) => id !== skip).map(([, group]) => group);
  return groupProblem(steps, new Set(graph.stages.map((s) => s.id)), linesOf(graph), others);
}

export function brokenGroups(graph: PipelineGraph): [string, StepGroup][] {
  return Object.entries(graph.layout.groups ?? {}).filter(([id, group]) => problemOfGroup(graph, group.steps, id) !== null);
}
