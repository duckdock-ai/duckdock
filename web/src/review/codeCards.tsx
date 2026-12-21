import { canvasOptions } from '../platform/canvas';
import { useDark } from '../platform/theme';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Background, BaseEdge, Controls, Handle, MarkerType, MiniMap, Panel, Position, ReactFlow, useReactFlow, useViewportStore, type Edge, type EdgeProps, type Node, type NodeProps, type NodeTypes } from '@xyflow/react';
import '@xyflow/react/style.css';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { ExpandButton, FullScreen } from '../platform/FullScreen';
import { useT } from '../platform/i18n';
import { CHANGE, PLANNED, type ChangedUnit, type Proof } from '../../../server/src/models/codeGraph.shared';
import { NavIcon } from '../platform/icons';
import { BOX, type Arrow, type Box, type Laid, type Point, type Size } from './chartLayout';
import { pathOf } from './Statechart';

export const CARD = { wide: 520, narrow: 280, head: 54, line: 18, foot: 12, more: 26, why: 22 };
export const SHORT = 14;
const MIN_ZOOM = 0.08;
const MAX_ZOOM = 2;
export const READABLE = 0.75;
const EDGE_ROOM = 32;
export const TONE = { added: 'added', changed: 'changed', removed: 'removed', waiting: 'waiting', extra: 'extra', same: 'same' } as const;
export type Tone = (typeof TONE)[keyof typeof TONE];

export const toneOf = (unit: ChangedUnit): Tone => {
  if (unit.change === CHANGE.removed) return TONE.removed;
  if (unit.planned === PLANNED.waiting) return TONE.waiting;
  if (unit.planned === PLANNED.extra) return TONE.extra;
  const byChange: Record<ChangedUnit['change'], Tone> = { [CHANGE.added]: TONE.added, [CHANGE.changed]: TONE.changed, [CHANGE.removed]: TONE.removed, [CHANGE.same]: TONE.same };
  return byChange[unit.change];
};
const codeOf = (unit: ChangedUnit): string[] => (unit.patch.length ? unit.patch : unit.head ? [unit.head] : []);
const shownOf = (unit: ChangedUnit, open: boolean) => (open ? codeOf(unit) : codeOf(unit).slice(0, SHORT));
export function sizeOf(unit: ChangedUnit, open: boolean): Size {
  const more = codeOf(unit).length > SHORT ? CARD.more : 0;
  return { width: unit.patch.length ? CARD.wide : CARD.narrow, height: CARD.head + (unit.why ? CARD.why : 0) + shownOf(unit, open).length * CARD.line + more + CARD.foot };
}

export interface UnitWords { more: (n: number) => string; less: string; why: string; ask: string; top: string; proof: Record<Proof, string> }
export type UnitNode = Node<{ unit: ChangedUnit; open: boolean; words: UnitWords; onToggle: (id: string) => void; onAsk: (unit: ChangedUnit) => void }, 'unit'>;
export function UnitCard({ data }: NodeProps<UnitNode>) {
  const { unit, open, words } = data;
  const all = codeOf(unit);
  return (
    <div className={`cc-unit ${toneOf(unit)}`}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <header>
        <span className="cc-name">{unit.name || words.top}</span>{unit.proof && <span className={`cc-proof ${unit.proof}`}>{words.proof[unit.proof]}</span>}<span className="cc-where">{unit.line ? `${unit.line}–${unit.end}` : ''}</span>
        <button type="button" className="cc-ask nodrag" aria-label={words.ask} title={words.ask} onClick={(e) => { e.stopPropagation(); data.onAsk(unit); }}><NavIcon name="chat" /></button>
      </header>
      {unit.why && <div className="cc-why">{words.why} {unit.why}</div>}
      <pre>{shownOf(unit, open).map((line, i) => <span key={`${i} ${line}`} className={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : ''}>{line || ' '}</span>)}</pre>
      {all.length > SHORT && <button type="button" className="cc-more nodrag" onClick={(e) => { e.stopPropagation(); data.onToggle(unit.id); }}>{open ? words.less : words.more(all.length - SHORT)}</button>}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

export type FrameNode = Node<{ label: string; folded: boolean; fold: string; unfold: string; onFold: (() => void) | null }, 'frame'>;
export function Frame({ data }: NodeProps<FrameNode>) {
  const label = data.folded ? data.unfold : data.fold;
  const { onFold } = data;
  return (
    <div className="cc-file">
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <span>{data.label}</span>
      {onFold && <button type="button" className="nodrag" aria-label={label} title={label} aria-expanded={!data.folded} onClick={(e) => { e.stopPropagation(); onFold(); }}><NavIcon name={data.folded ? 'expand' : 'collapse'} /></button>}
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}

export type RoutedEdge = Edge<{ points: Point[] }, 'routed'>;
function Routed({ data, markerEnd }: EdgeProps<RoutedEdge>) {
  const path = pathOf(data?.points ?? []);
  return <><path className="cc-casing" d={path} /><BaseEdge path={path} {...(markerEnd ? { markerEnd } : {})} /></>;
}
const edgeTypes = { routed: Routed };

export interface Drawing { kind: string; ink: string }
export function edgesOf(laid: Laid, picked: string | null, drawing: (arrow: Arrow) => Drawing): RoutedEdge[] {
  return laid.arrows.map((arrow): RoutedEdge => {
    const hot = picked !== null && (arrow.from === picked || arrow.to === picked);
    const { kind, ink } = drawing(arrow);
    return { id: arrow.id, source: arrow.from, target: arrow.to, type: 'routed', data: { points: arrow.points }, markerEnd: { type: MarkerType.ArrowClosed, color: ink }, className: `cc-edge ${kind}${hot ? ' hot' : picked ? ' dim' : ''}`, zIndex: Number(hot), animated: hot, selectable: false };
  });
}
export function dimmed<T extends Node>(nodes: T[], laid: Laid, picked: string | null): T[] {
  if (!picked) return nodes;
  const near = new Set([picked]);
  for (const arrow of laid.arrows) if (arrow.from === picked) near.add(arrow.to); else if (arrow.to === picked) near.add(arrow.from);
  return nodes.map((node) => (node.type !== 'frame' && !near.has(node.id) ? { ...node, className: 'dim' } : node));
}

export interface Placed { box: Box; frame: boolean; at: { id: string; position: Point; style: { width: number; height: number }; draggable: false; parentId?: string } }
export function placing(laid: Laid): Placed[] {
  const area = (box: Box) => box.width * box.height;
  const frames = laid.boxes.filter((box) => box.kind === BOX.region || box.kind === BOX.parent).sort((a, b) => area(b) - area(a));
  const holds = (frame: Box, box: Box) => frame !== box && area(frame) > area(box) && box.x >= frame.x && box.y >= frame.y && box.x + box.width <= frame.x + frame.width && box.y + box.height <= frame.y + frame.height;
  const place = (box: Box, frame: boolean): Placed => {
    const parent = frames.filter((f) => holds(f, box)).at(-1);
    return { box, frame, at: { id: box.id, draggable: false, style: { width: box.width, height: box.height }, position: { x: box.x - (parent?.x ?? 0), y: box.y - (parent?.y ?? 0) }, ...(parent ? { parentId: parent.id } : {}) } };
  };
  return [...frames.map((box) => place(box, true)), ...laid.boxes.filter((box) => box.kind === BOX.state).map((box) => place(box, false))];
}

export interface Bounds { x: number; y: number; width: number; height: number }
export function boundsOf(laid: Laid, ids: Set<string> | null): Bounds {
  const boxes = laid.boxes.filter((box) => !ids || ids.has(box.id));
  if (!boxes.length) return { x: 0, y: 0, width: 0, height: 0 };
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
}
export function Opening({ bounds, smallest }: { bounds: Bounds; smallest: number }) {
  const flow = useReactFlow();
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !width || !height || !bounds.width) return;
    opened.current = true;
    const fits = Math.min((width - EDGE_ROOM * 2) / bounds.width, (height - EDGE_ROOM * 2) / bounds.height, 1);
    const zoom = Math.max(fits, smallest);
    const centred = { x: (width - bounds.width * zoom) / 2, y: (height - bounds.height * zoom) / 2 };
    const at = fits >= smallest ? centred : { x: EDGE_ROOM, y: EDGE_ROOM };
    void flow.setViewport({ x: at.x - bounds.x * zoom, y: at.y - bounds.y * zoom, zoom });
  }, [flow, width, height, bounds, smallest]);
  return null;
}

export const flipped = <T,>(was: Set<T>, item: T) => { const next = new Set(was); if (!next.delete(item)) next.add(item); return next; };

interface CanvasProps {
  drawn: { nodes: Node[]; edges: RoutedEdge[] } | null; nodeTypes: NodeTypes; shownAs: string; picked: string | null; onPick: (id: string | null) => void;
  full: boolean; onFull: (full: boolean) => void; minimap: boolean; legend: ReactNode; tools: (full: boolean) => ReactNode; children: ReactNode; toolsInBar?: boolean;
}
export function CodeCanvas(props: CanvasProps) {
  const t = useT();
  return (
    <>
      <CodeSurface {...props} full={false} />
      <FullScreen isOpen={props.full} onClose={() => props.onFull(false)} label={t.diagram.canvas}><CodeSurface {...props} full /></FullScreen>
    </>
  );
}

function CodeSurface({ drawn, nodeTypes, shownAs, picked, onPick, full, onFull, minimap, legend, tools, children, toolsInBar }: CanvasProps) {
  const canvasMode = useDark() ? 'dark' : 'light';
  const t = useT();
  const surface = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (e.target instanceof Element && !surface.current?.contains(e.target)) setHeld(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, []);
  const moves = held || full;
  return (
    <div ref={surface} className={`change-canvas${full ? ' full' : ''}${moves ? ' held' : ''}`} onPointerDownCapture={() => setHeld(true)}>
      {toolsInBar ? <div className="cc-legend cc-bar"><div className="cc-tools">{tools(full)}<ExpandButton full={full} onFull={onFull} /></div>{legend}</div> : <div className="cc-legend">{legend}</div>}
      <div className="cc-flow">
        {!drawn && <div className="sc-loading" role="status"><Spinner size="sm" /><Text color="secondary">{t.review.drawing}</Text></div>}
        {drawn && !moves && <span className="cc-hint">{t.review.holdHint}</span>}
        {drawn && (
          <ReactFlow proOptions={canvasOptions}
            onlyRenderVisibleElements key={`${full} ${shownAs}`} nodes={drawn.nodes} edges={drawn.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} forceColorMode={canvasMode} minZoom={MIN_ZOOM} maxZoom={MAX_ZOOM} nodesDraggable={false} nodesConnectable={false} deleteKeyCode={null} zoomOnDoubleClick={false} zoomOnScroll={moves} zoomOnPinch={moves} panOnDrag={moves} preventScrolling={moves}
            onNodeClick={(_, node) => onPick(node.type === 'frame' || picked === node.id ? null : node.id)} onPaneClick={() => onPick(null)}
          >
            {children}
            <Background gap={CARD.more} />
            <Controls showInteractive={false} />
            {minimap && <MiniMap pannable zoomable />}
            {!toolsInBar && (
              <Panel position="top-right">
                <div className="cc-tools">
                  {tools(full)}
                  <ExpandButton full={full} onFull={onFull} />
                </div>
              </Panel>
            )}
          </ReactFlow>
        )}
      </div>
    </div>
  );
}
