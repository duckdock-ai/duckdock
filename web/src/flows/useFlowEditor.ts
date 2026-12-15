import { useCallback, useEffect, useRef, useState } from 'react';
import { useEdgesState, useNodesInitialized, useNodesState, useReactFlow } from '@xyflow/react';
import { api, PASS, START, type Pipeline, type PipelineGraph, type Point, type Project, type State } from '../platform/api';
import { fromFlow, isGroup, isStage, isSticky, kindText, placedAll, stepIssue, toFlow, type FlowNode, type RouteEdge, type StageData, type StageNode } from './Flow';
import { tidyPlaces } from './flowTidy';
import type { LineRoute } from './flowLines';
import { routeLayers, STEP_ID_CHARS, withAddedLine, withLineMoved, withLink, withoutStep, withPasted, withPatch, withStepAt, withStepOn, type Diagram } from './flowGraph';
import { useT, type Dict } from '../platform/i18n';
import type { PickedStep } from './stepPicks';
import { STICKY, type StickyData } from './FlowSticky';
import { GROUP, type GroupData } from './FlowGroup';
import { brokenGroups, problemOfGroup } from './flowGroups';
import { nextGroupName, type GroupProblem } from '../../../server/src/shapes/stepGroups.shared';
import { MAX_STEP_NAME_CHARS, NOTE_COLORS } from '../../../server/src/shapes/pipeline.shared';
import { holdScreen } from '../platform/unsaved';

const TOUCHED = 'agent-touch';
const EMPTY: PipelineGraph = { stages: [], edges: [], layout: { steps: {}, bends: {} } };
const DEFAULT_LOOPS = 2;
const HISTORY = 50;
const FIT = { padding: 0.2, maxZoom: 1 };
const COPY_OFFSET: Point = { x: 40, y: 130 };

function useHistory(current: Diagram, apply: (d: Diagram) => void) {
  const [stacks, setStacks] = useState<{ past: Diagram[]; future: Diagram[] }>({ past: [], future: [] });
  const now = useRef(current);
  useEffect(() => { now.current = current; });
  const commit = useCallback(() => setStacks((s) => ({ past: [...s.past.slice(1 - HISTORY), now.current], future: [] })), []);
  const undo = () => {
    const snap = stacks.past.at(-1);
    if (!snap) return;
    setStacks({ past: stacks.past.slice(0, -1), future: [...stacks.future, now.current] });
    apply(snap);
  };
  const redo = () => {
    const snap = stacks.future.at(-1);
    if (!snap) return;
    setStacks({ past: [...stacks.past, now.current], future: stacks.future.slice(0, -1) });
    apply(snap);
  };
  return { now, commit, undo, redo, canUndo: stacks.past.length > 0, canRedo: stacks.future.length > 0, forget: () => setStacks({ past: [], future: [] }) };
}

function problemOf(t: Dict, name: string, graph: PipelineGraph, state: State): string | null {
  if (!name.trim()) return t.pipelines.needName;
  if (!graph.stages.length) return t.pipelines.needStage;
  if (!graph.edges.some((e) => e.from === START)) return t.pipelines.needStart;
  for (const stage of graph.stages) {
    const issue = stepIssue(stage, state.agents);
    if (issue?.lacks === 'agent') return t.pipelines.needAgent(stage.name);
    if (issue?.lacks === 'setting') return t.steps.settingMissing(stage.name, t.steps.settings[issue.setting]?.label ?? issue.setting);
  }
  return null;
}

const pickedPlace = (t: Dict, step: PickedStep) => ({ kind: step.kind, name: (step.name ?? kindText(t, step.kind).name).slice(0, MAX_STEP_NAME_CHARS), settings: step.settings });

function diagramOps(change: (next: (d: Diagram) => Diagram) => void, apply: (d: Diagram) => void, now: { current: Diagram }, t: Dict) {
  const selectedIds = () => now.current.nodes.filter((n) => isStage(n) && n.selected).map((n) => n.id);
  return {
    insertOn: (edgeId: string, step: PickedStep) => change((d) => withStepOn(d, edgeId, pickedPlace(t, step))),
    addAt: (step: PickedStep, at: Point, from?: { source: string; on: string }) => change((d) => withStepAt(d, { ...pickedPlace(t, step), at, ...(from ? { from } : {}) })),
    bend: (edgeId: string, route: LineRoute | null, settled: boolean) => {
      const next = (d: Diagram): Diagram => ({ nodes: d.nodes, edges: d.edges.map((e) => (e.id === edgeId ? { ...e, data: { on: e.data?.on ?? PASS, ...(route ? { bends: route } : {}) } } : e)) });
      if (settled) change(next); else apply(next(now.current));
    },
    paste: (clip: Diagram, shift: Point) => change((d) => withPasted(d, clip, shift)),
    nudge: (by: Point) => { const ids = selectedIds(); if (ids.length) change((d) => ({ edges: d.edges, nodes: d.nodes.map((n) => (ids.includes(n.id) ? { ...n, position: { x: n.position.x + by.x, y: n.position.y + by.y } } : n)) })); },
    toggleOff: (ids: string[]) => change((d) => ({ edges: d.edges, nodes: d.nodes.map((n) => (ids.includes(n.id) && isStage(n) ? { ...n, data: { ...n.data, policy: { ...n.data.policy, off: n.data.policy?.off ? undefined : true } } } : n)) })),
    rename: (stageId: string, name: string) => change((d) => withPatch(d, stageId, { name: name.slice(0, MAX_STEP_NAME_CHARS) })),
    removeSelected: () => {
      const ids = selectedIds();
      const notes = now.current.nodes.filter((n) => isSticky(n) && n.selected).map((n) => n.id);
      const line = now.current.edges.find((e) => e.selected);
      if (ids.length || notes.length) change((d) => { const left = ids.reduce(withoutStep, d); return { edges: left.edges, nodes: left.nodes.filter((n) => !notes.includes(n.id)) }; });
      else if (line) change((d) => ({ nodes: d.nodes, edges: d.edges.filter((e) => e.id !== line.id) }));
    },
    selectedIds,
    addSticky: (at: Point, text: string) => { const id = `note-${crypto.randomUUID().slice(0, STEP_ID_CHARS)}`; change((d) => ({ edges: d.edges, nodes: [...d.nodes.map((n) => ({ ...n, selected: false })), { id, type: 'sticky', position: at, width: STICKY.width, height: STICKY.height, zIndex: STICKY.behind, selected: true, data: { text, color: NOTE_COLORS[0] } }] })); return id; },
    patchSticky: (id: string, patch: Partial<StickyData>) => change((d) => ({ edges: d.edges, nodes: d.nodes.map((n) => (n.id === id && isSticky(n) ? { ...n, data: { ...n.data, ...patch } } : n)) })),
    removeSticky: (id: string) => change((d) => ({ edges: d.edges, nodes: d.nodes.filter((n) => n.id !== id) })),
    addGroup: (steps: string[], name: string) => { const id = `group-${crypto.randomUUID().slice(0, STEP_ID_CHARS)}`; change((d) => ({ edges: d.edges, nodes: [...d.nodes, { id, type: 'group', position: { x: 0, y: 0 }, zIndex: GROUP.behind, data: { name, steps } }] })); return id; },
    patchGroup: (id: string, patch: Partial<GroupData>) => change((d) => ({ edges: d.edges, nodes: d.nodes.map((n) => (n.id === id && isGroup(n) ? { ...n, data: { ...n.data, ...patch } } : n)) })),
    ungroup: (id: string) => change((d) => ({ edges: d.edges, nodes: d.nodes.filter((n) => n.id !== id) })),
  };
}

function useAutoTidy(pending: boolean, done: (places: Record<string, Point>) => void) {
  const ready = useNodesInitialized();
  const now = useRef(done);
  useEffect(() => { now.current = done; });
  const running = useRef(false);
  const nodes = useReactFlow<FlowNode, RouteEdge>();
  useEffect(() => {
    if (!pending || !ready || running.current) return;
    running.current = true;
    void tidyPlaces(nodes.getNodes(), nodes.getEdges(), (id) => nodes.getInternalNode(id)?.internals.handleBounds).then((places) => { running.current = false; now.current(places); });
  }, [pending, ready, nodes]);
}

function withoutGroups(drawn: PipelineGraph, gone: string[]): PipelineGraph {
  if (!gone.length) return drawn;
  const { groups, ...layout } = drawn.layout;
  const left = Object.entries(groups ?? {}).filter(([id]) => !gone.includes(id));
  return { ...drawn, layout: left.length ? { ...layout, groups: Object.fromEntries(left) } : layout };
}

export const NEW_FLOW = 'new';
export function useFlowEditor(state: State, project: Project | undefined, notify: (m: string) => void, pick?: string | null) {
  const t = useT();
  const first = pick === NEW_FLOW ? undefined : state.pipelines.find((p) => p.id === pick) ?? state.pipelines.find((p) => p.id === project?.pipeline_id) ?? state.pipelines[0];
  const [id, setId] = useState<string | null>(first?.id ?? null);
  const [name, setName] = useState(first?.name ?? '');
  const [maxLoops, setMaxLoops] = useState(first?.max_loops ?? DEFAULT_LOOPS);
  const [initial] = useState(() => toFlow(first ?? EMPTY));
  const [untidy, setUntidy] = useState(() => !placedAll(first ?? EMPTY));
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<RouteEdge>(initial.edges);
  const { fitView, getInternalNode } = useReactFlow();
  const fail = (e: Error) => notify(e.message);
  const apply = useCallback((d: Diagram) => { setNodes(d.nodes); setEdges(d.edges); }, [setNodes, setEdges]);
  const history = useHistory({ nodes, edges }, apply);
  const refit = () => { void fitView(FIT); };
  const change = (next: (d: Diagram) => Diagram) => { history.commit(); apply(next(history.now.current)); };

  const graph = () => fromFlow(nodes, edges);
  const signature = (n: string, loops: number, g: PipelineGraph) => JSON.stringify({ name: n, maxLoops: loops, ...g });
  const [baseline, setBaseline] = useState(() => signature(first?.name ?? '', first?.max_loops ?? DEFAULT_LOOPS, fromFlow(initial.nodes, initial.edges)));
  const dirty = signature(name, maxLoops, graph()) !== baseline;
  useEffect(() => { holdScreen(dirty); return () => holdScreen(false); }, [dirty]);
  const placed = (d: Diagram, places: Record<string, Point>): Diagram => ({ nodes: d.nodes.map((n) => ({ ...n, position: places[n.id] ?? n.position })), edges: d.edges.map((e) => ({ ...e, data: { on: e.data?.on ?? PASS } })) });
  useAutoTidy(untidy, (places) => {
    const next = placed(history.now.current, places);
    apply(next);
    setBaseline(signature(name, maxLoops, fromFlow(next.nodes, next.edges)));
    setUntidy(false);
    refit();
  });

  const open = (p?: Pipeline) => {
    const flow = toFlow(p ?? EMPTY);
    setId(p?.id ?? null); setName(p?.name ?? ''); setMaxLoops(p?.max_loops ?? DEFAULT_LOOPS);
    apply(flow);
    setUntidy(!placedAll(p ?? EMPTY));
    history.forget();
    setBaseline(signature(p?.name ?? '', p?.max_loops ?? DEFAULT_LOOPS, fromFlow(flow.nodes, flow.edges)));
    refit();
  };
  const addStage = (data: StageData, position: Point): string => {
    const stageId = crypto.randomUUID().slice(0, STEP_ID_CHARS);
    const node: StageNode = { id: stageId, type: 'stage', position, data, selected: true };
    change((d) => ({ edges: d.edges, nodes: [...d.nodes.map((n) => ({ ...n, selected: false })), node] }));
    return stageId;
  };
  const save = () => {
    const issue = problemOf(t, name, graph(), state);
    if (issue) { notify(issue); return; }
    const broken = brokenGroups(graph());
    if (broken.length) { change((d) => ({ edges: d.edges, nodes: d.nodes.filter((n) => !broken.some(([id]) => id === n.id)) })); notify(t.canvas.groupsDropped(broken.map(([, g]) => g.name).join(', '))); }
    const drawn = withoutGroups(graph(), broken.map(([id]) => id));
    const body = { name: name.trim(), max_loops: maxLoops, ...drawn };
    (id ? api(`/pipelines/${id}`, 'PATCH', body) : api<Pipeline>('/pipelines', 'POST', body).then((p) => setId(p.id)))
      .then(() => { notify(t.pipelines.saved); setBaseline(signature(name, maxLoops, drawn)); }).catch(fail);
  };

  const ops = diagramOps(change, apply, history.now, t);
  return {
    id, name, setName, maxLoops, setMaxLoops, nodes, edges, onNodesChange, onEdgesChange, history, dirty, open, save, graph, fail,
    saved: state.pipelines.find((p) => p.id === id),
    layers: routeLayers(edges),
    selected: nodes.find((n): n is StageNode => isStage(n) && !!n.selected),
    selectedCount: nodes.filter((n) => isStage(n) && n.selected).length,
    ...ops,
    issue: problemOf(t, name, graph(), state),
    select: (stageId: string | null) => setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === stageId }))),
    selectMany: (ids: string[]) => setNodes((ns) => ns.map((n) => ({ ...n, selected: ids.includes(n.id) }))),
    group: (ids: string[]): { problem: GroupProblem } | { id: string } => {
      const drawn = graph();
      const problem = problemOfGroup(drawn, ids);
      return problem ? { problem } : { id: ops.addGroup(ids, nextGroupName(t.canvas.groupDefault, Object.values(drawn.layout.groups ?? {}).map((g) => g.name))) };
    },
    addStage,
    link: (source: string, target: string | null, on: string) => change((d) => ({ nodes: d.nodes, edges: withLink(d.edges, source, target, on) })),
    addLine: (source: string, target: string, on: string) => change((d) => ({ nodes: d.nodes, edges: withAddedLine(d.edges, source, target, on) })),
    disconnect: (stageId: string) => change((d) => ({ nodes: d.nodes, edges: d.edges.filter((e) => e.source !== stageId && e.target !== stageId) })),
    selectedLine: nodes.some((n) => isStage(n) && n.selected) ? undefined : edges.find((e) => e.selected),
    selectLine: (edgeId: string | null) => setEdges((es) => es.map((e) => ({ ...e, selected: e.id === edgeId }))),
    retarget: (line: RouteEdge, target: string) => change((d) => ({ nodes: d.nodes, edges: withLineMoved(d.edges, line, { source: line.source, target, on: line.data?.on ?? PASS }).map((e) => ({ ...e, selected: e.source === line.source && e.target === target })) })),
    relink: (line: RouteEdge, to: { source: string; target: string; sourceHandle?: string | null }) => change((d) => ({ nodes: d.nodes, edges: withLineMoved(d.edges, line, { source: to.source, target: to.target, on: to.sourceHandle ?? PASS }) })),
    dropEdge: (edgeId: string) => change((d) => ({ nodes: d.nodes, edges: d.edges.filter((e) => e.id !== edgeId) })),
    patch: (stageId: string, f: Partial<StageData>) => change((d) => withPatch(d, stageId, f)),
    remove: (stageId: string) => change((d) => withoutStep(d, stageId)),
    duplicate: (node: StageNode) => { addStage({ ...node.data }, { x: node.position.x + COPY_OFFSET.x, y: node.position.y + COPY_OFFSET.y }); },
    layout: () => { history.commit(); void tidyPlaces(history.now.current.nodes, history.now.current.edges, (nodeId) => getInternalNode(nodeId)?.internals.handleBounds).then((places) => { apply(placed(history.now.current, places)); refit(); }); },
    fit: () => void fitView(FIT),
    show: (d: Diagram, touched: string[]) => { apply({ edges: d.edges, nodes: d.nodes.map((n) => ({ ...n, selected: false, className: touched.includes(n.id) ? TOUCHED : undefined })) }); refit(); },
    replace: (p: Partial<Pipeline>) => { change(() => toFlow({ stages: p.stages ?? [], edges: p.edges ?? [], layout: p.layout ?? EMPTY.layout })); setUntidy(!placedAll({ stages: p.stages ?? [], edges: [], layout: p.layout ?? EMPTY.layout })); setName(p.name ?? name); setMaxLoops(p.max_loops ?? maxLoops); },
  };
}
export type FlowEditor = ReturnType<typeof useFlowEditor>;
