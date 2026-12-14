import { useContext, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { BaseEdge, EdgeLabelRenderer, useNodesData, useNodesStore, useReactFlow, type EdgeProps } from '@xyflow/react';
import { outcomesOf } from '../../../server/src/shapes/outcomes.shared';
import { PASS, stepType, type Point } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { FlowContext, type FlowNode, type LineMark, type RouteEdge } from './Flow';
import { COLUMN } from './flowLayout';
import { cornerFree, cornersOf, defaultRoute, linePath, middleOf, movedCorner, splitAt, withoutCorner, type LineEnds, type LineRoute } from './flowLines';

const reducedMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const EDGE_REACH = 24;
const TOOLS_LIFT = 22;
const DOT_RADIUS = 4;
const DOT_SECONDS = '1.4s';
const HALF = 2;

function useClearBelow(left: number, right: number): number {
  return useNodesStore((store) => {
    let most = Number.NEGATIVE_INFINITY;
    for (const node of store.nodeLookup.values()) {
      const at = node.internals.positionAbsolute;
      const width = node.measured.width ?? 0;
      if (at.x + width >= left && at.x <= right) most = Math.max(most, at.y + (node.measured.height ?? 0));
    }
    return most;
  });
}

function useRework(source: string, on: string): boolean {
  const from = useNodesData<FlowNode>(source);
  if (from?.type !== 'stage') return false;
  return outcomesOf(stepType(from.data.kind)?.outcomes, from.data).find((o) => o.id === on)?.rework === true;
}

interface BendProps { edgeId: string; route: LineRoute; corner: number; at: Point; shown: boolean }
function Bend({ edgeId, route, corner, at, shown }: BendProps) {
  const t = useT();
  const { onBend } = useContext(FlowContext);
  const { screenToFlowPosition } = useReactFlow();
  const started = useRef<LineRoute | null>(null);
  if (!onBend) return null;
  const move = (e: ReactPointerEvent) => {
    if (!started.current) return;
    onBend(edgeId, movedCorner(started.current, corner, screenToFlowPosition({ x: e.clientX, y: e.clientY })), false);
  };
  const free = cornerFree(route, corner);
  return (
    <div
      className={`line-bend nodrag nopan${free ? '' : ' sideways'}${shown ? ' on' : ''}`} role="button" tabIndex={-1} aria-label={t.canvas.bend} title={t.canvas.bendHint}
      style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}
      onPointerDown={(e) => { e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); started.current = route; onBend(edgeId, route, true); }}
      onPointerMove={move}
      onPointerUp={() => { started.current = null; }}
      onDoubleClick={(e) => { e.stopPropagation(); onBend(edgeId, withoutCorner(route, corner) ?? (route.length > 1 ? route : null), true); }}
    />
  );
}

function LineTools({ id, at, active }: { id: string; at: Point; active: boolean }) {
  const t = useT();
  const { onInsertOn, onDropEdge } = useContext(FlowContext);
  if (!onDropEdge) return null;
  return (
    <div className={`edge-tools nodrag nopan${active ? ' on' : ''}`} onClick={(e) => e.stopPropagation()} style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y - TOOLS_LIFT}px)` }}>
      {onInsertOn && <button type="button" className="edge-tool" aria-label={t.flow.insertHere} title={t.flow.insertHere} onClick={(e) => onInsertOn(id, { x: e.clientX, y: e.clientY })}><NavIcon name="plus" /></button>}
      <button type="button" className="edge-tool" aria-label={t.pipelines.menuDeleteEdge} title={t.pipelines.menuDeleteEdge} onClick={() => onDropEdge(id)}><NavIcon name="trash" /></button>
    </div>
  );
}

const lineTone = (on: string, rework: boolean, mark: LineMark | undefined, data: RouteEdge['data']) => ['line', on === PASS ? 'pass' : 'branch', rework && 'rework', data?.bends && 'bent', mark && `line-${mark.tone}`, data?.live && 'live', data?.through && 'through'].filter(Boolean).join(' ');
function LineCount({ mark, counted, at }: { mark: LineMark | undefined; counted: number | undefined; at: Point }) {
  const t = useT();
  if (counted) return <span className="edge-count line-counted" title={t.canvas.lineCountHint(counted)} style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}>{counted}</span>;
  if (mark?.count === undefined || mark.count < HALF) return null;
  return <span className={`edge-count line-${mark.tone}`} style={{ transform: `translate(-50%, -50%) translate(${at.x}px, ${at.y}px)` }}>×{mark.count}</span>;
}

function RouteEdgeView({ id, selected, source, sourceX, sourceY, targetX, targetY, data, markerEnd }: EdgeProps<RouteEdge>) {
  const surroundings = useContext(FlowContext);
  const { hoveredEdge, lineMarks, counts } = surroundings;
  const onBend = data?.through ? undefined : surroundings.onBend;
  const { screenToFlowPosition } = useReactFlow();
  const on = data?.on ?? PASS;
  const ends: LineEnds = { from: { x: sourceX, y: sourceY }, to: { x: targetX, y: targetY } };
  const clear = useClearBelow(Math.min(sourceX, targetX), Math.max(sourceX, targetX));
  const route = data?.bends ?? defaultRoute(ends, clear, Math.max(0, Math.round((sourceX - targetX) / COLUMN)));
  const { path, points } = linePath(route, ends);
  const middle = middleOf(points);
  const rework = useRework(source, on);
  const mark = lineMarks?.[id];
  const active = !!selected || hoveredEdge === id;
  const tone = lineTone(on, rework, mark, data);
  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} interactionWidth={0} className={tone} />
      <path d={path} fill="none" strokeOpacity={0} strokeWidth={EDGE_REACH} className="react-flow__edge-interaction" onDoubleClick={onBend ? (e) => { e.stopPropagation(); onBend(id, splitAt(route, ends, screenToFlowPosition({ x: e.clientX, y: e.clientY })), true); } : undefined} />
      {data?.live && !reducedMotion && <circle className="edge-dot" r={DOT_RADIUS}><animateMotion dur={DOT_SECONDS} repeatCount="indefinite" path={path} /></circle>}
      <EdgeLabelRenderer>
        <LineCount mark={mark} counted={counts?.of.lines[`${source}:${data?.on ?? PASS}`]} at={middle} />
        {!data?.through && <LineTools id={id} at={middle} active={active} />}
        {onBend && cornersOf(route, ends).map((at, corner) => <Bend key={corner} edgeId={id} route={route} corner={corner} at={at} shown={active} />)}
      </EdgeLabelRenderer>
    </>
  );
}

export const edgeTypes = { route: RouteEdgeView };
