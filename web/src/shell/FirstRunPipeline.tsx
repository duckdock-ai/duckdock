import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Background, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TASK_AGENT } from '../../../server/src/shapes/steps.shared';
import { command, type PipelineGraph, type Project, type State } from '../platform/api';
import { canvasOptions } from '../platform/canvas';
import { CoachMarks, type CoachMark } from '../platform/CoachMarks';
import { useT } from '../platform/i18n';
import { useDark } from '../platform/theme';
import { FlowContext, isStage, nodeTypes, toFlow, type FlowNode } from '../flows/Flow';
import { edgeTypes } from '../flows/FlowLine';
import { MIN_ZOOM, STEP_WIDTH } from '../flows/flowLayout';
import { StepNav, type StepMoves } from './FirstRunFrame';
import { hasProcessFile, type ProcessFiles } from './FirstRunProject';
import { TOUR, tourTargets, type TourTarget } from './pipelineTour';

const SAMPLE = 'spike';
const BY_AGENT = new Set(['work', 'review']);
const FIT = { padding: 0.08, maxZoom: 1 };
const FOCUS = { padding: 0.3, maxZoom: 1, duration: 320 };
const TERMINAL_WIDTH = 110;
const COLUMN_GAP = 64;
const FILE_HEIGHT = 520;
const SHOWN = ['canvas', 'file'] as const;
type Shown = (typeof SHOWN)[number];
interface Template { key: string; name: string; steps: { id: string; name: string; kind: string }[]; lines: { from: string; to: string; on: string }[] }
export interface Meet { shown: Shown; setShown: (shown: Shown) => void; touring: boolean; setTouring: (touring: boolean) => void }
interface Shownflow { graph: PipelineGraph; name: string; own: boolean }

export function useMeet(): Meet {
  const [shown, setShown] = useState<Shown>('canvas');
  const [touring, setTouring] = useState(true);
  return { shown, setShown, touring, setTouring };
}

function useSample(wanted: boolean): Template | null {
  const [sample, setSample] = useState<Template | null>(null);
  useEffect(() => {
    if (!wanted) return undefined;
    let current = true;
    command<Template[]>('pipeline.templates').then((all) => { if (current) setSample(all.find((one) => one.key === SAMPLE) ?? all[0] ?? null); }).catch(() => undefined);
    return () => { current = false; };
  }, [wanted]);
  return sample;
}

function useShownFlow(state: State, project: Project | undefined): Shownflow | null {
  const own = state.pipelines.find((one) => one.id === project?.pipeline_id);
  const sample = useSample(!own);
  return useMemo(() => {
    if (own) return { graph: own, name: own.name, own: true };
    if (!sample) return null;
    const stages = sample.steps.map((one) => ({ id: one.id, name: one.name, kind: one.kind, agent_id: BY_AGENT.has(one.kind) ? TASK_AGENT : '' }));
    return { graph: { stages, edges: sample.lines, layout: { steps: {}, bends: {} } }, name: sample.name, own: false };
  }, [own, sample]);
}

function useFileText(project: Project | undefined, read: ProcessFiles | null): string {
  const [exported, setExported] = useState('');
  const kept = read && hasProcessFile(read) ? read.files[read.main] ?? '' : '';
  const id = project?.id ?? '';
  const main = read?.main ?? '';
  useEffect(() => {
    if (kept || !id || !main) return undefined;
    let current = true;
    command<{ files: Record<string, string> }>('process_file.export', { project_id: id }).then((got) => { if (current) setExported(got.files[main] ?? ''); }).catch(() => undefined);
    return () => { current = false; };
  }, [kept, id, main]);
  return kept || exported;
}

const selectorOf = (target: TourTarget): string | null => {
  if (!target) return null;
  return `.react-flow__node[data-id="${'node' in target ? target.node : target.line.from}"]`;
};
const nodesOf = (target: TourTarget): string[] => (!target ? [] : 'node' in target ? [target.node] : [target.line.from, target.line.to]);

interface Toured extends CoachMark { nodes: string[] }
function useMarks(graph: PipelineGraph): Toured[] {
  const words = useT().firstRun.onboard.marks;
  return useMemo(() => {
    const targets = tourTargets(graph);
    return TOUR.map((stop) => ({ id: stop, target: selectorOf(targets[stop]), nodes: nodesOf(targets[stop]), title: words[stop].title, body: words[stop].body }));
  }, [graph, words]);
}

function closer(nodes: FlowNode[]): FlowNode[] {
  const columns = [...new Set(nodes.map((one) => one.position.x))].sort((a, b) => a - b);
  const widths = columns.map((x) => (nodes.some((one) => one.position.x === x && isStage(one)) ? STEP_WIDTH : TERMINAL_WIDTH));
  const starts = new Map(columns.map((x, i) => [x, widths.slice(0, i).reduce((sum, width) => sum + width + COLUMN_GAP, 0)]));
  return nodes.map((one) => ({ ...one, position: { x: starts.get(one.position.x) ?? one.position.x, y: one.position.y } }));
}

function Drawn({ flow, state, meet, frame }: { flow: Shownflow; state: State; meet: Meet; frame: RefObject<HTMLDivElement | null> }) {
  const mode = useDark() ? 'dark' : 'light';
  const drawn = useMemo(() => { const laid = toFlow(flow.graph); return { nodes: closer(laid.nodes), edges: laid.edges }; }, [flow.graph]);
  const context = useMemo(() => ({ agents: state.agents, currentId: null, live: {} }), [state.agents]);
  const marks = useMarks(flow.graph);
  const { fitView } = useReactFlow();
  const [ready, setReady] = useState(false);
  const [moved, setMoved] = useState(0);
  const touring = ready && meet.touring;
  const show = useCallback((mark: CoachMark) => { const ids = marks.find((one) => one.id === mark.id)?.nodes ?? []; void fitView({ ...FOCUS, ...(ids.length ? { nodes: ids.map((id) => ({ id })) } : {}) }); }, [marks, fitView]);
  useEffect(() => { if (ready && !meet.touring) void fitView({ ...FIT, duration: FOCUS.duration }); }, [ready, meet.touring, fitView]);
  return (
    <FlowContext.Provider value={context}>
      <ReactFlow proOptions={canvasOptions} nodes={drawn.nodes} edges={drawn.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} forceColorMode={mode} fitView fitViewOptions={FIT} minZoom={MIN_ZOOM}
        nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} edgesFocusable={false} zoomOnDoubleClick={false} preventScrolling={false} disableKeyboardA11y
        onInit={() => setReady(true)} onMoveEnd={() => setMoved((n) => n + 1)}>
        <Background />
      </ReactFlow>
      {touring && <CoachMarks marks={marks} within={frame} moved={moved} onShow={show} onEnd={() => meet.setTouring(false)} />}
    </FlowContext.Provider>
  );
}

function Canvas({ flow, state, meet }: { flow: Shownflow; state: State; meet: Meet }) {
  const frame = useRef<HTMLDivElement>(null);
  return (
    <div className="intro-canvas canvas" ref={frame}>
      <ReactFlowProvider><Drawn flow={flow} state={state} meet={meet} frame={frame} /></ReactFlowProvider>
    </div>
  );
}

export function PipelinePreview({ state, project, read, meet }: { state: State; project: Project | undefined; read: ProcessFiles | null; meet: Meet }) {
  const words = useT().firstRun.onboard.pipeline;
  const flow = useShownFlow(state, project);
  const file = useFileText(project, read);
  if (meet.shown === 'file') return file ? <CodeBlock code={file} language="yaml" title={read?.main} maxHeight={FILE_HEIGHT} width="100%" size="sm" /> : <Text color="secondary">{words.noFile}</Text>;
  return flow ? <><Text weight="semibold">{flow.name}</Text><Canvas key={flow.name} flow={flow} state={state} meet={meet} /></> : null;
}

export function PipelineStep({ state, project, read, meet, nav }: { state: State; project: Project | undefined; read: ProcessFiles | null; meet: Meet; nav: StepMoves }) {
  const t = useT();
  const words = t.firstRun.onboard.pipeline;
  const own = !!state.pipelines.find((one) => one.id === project?.pipeline_id);
  return (
    <>
      <Text>{own ? words.own : words.sample}</Text>
      <SegmentedControl label={words.viewLabel} value={meet.shown} onChange={(next) => { const picked = SHOWN.find((one) => one === next); if (picked) meet.setShown(picked); }}>
        {SHOWN.map((one) => <SegmentedControlItem key={one} value={one} label={words.views[one]} />)}
      </SegmentedControl>
      {meet.shown === 'canvas' && !meet.touring && <span><Button variant="secondary" size="sm" label={words.tourAgain} onClick={() => meet.setTouring(true)} /></span>}
      {meet.shown === 'file' && <Text type="supporting" color="secondary">{!project ? words.noFile : hasProcessFile(read) ? words.fileNote : words.fileWouldBe}</Text>}
      <StepNav nav={{ onBack: nav.onBack, onLater: null, next: { label: t.firstRun.onboard.next, onClick: nav.onNext } }} />
    </>
  );
}
