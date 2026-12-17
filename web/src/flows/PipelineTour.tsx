import { useCallback, useMemo, type RefObject } from 'react';
import { useReactFlow, useViewport } from '@xyflow/react';
import type { PipelineGraph } from '../platform/api';
import { CoachMarks, type CoachMark } from '../platform/CoachMarks';
import { useT } from '../platform/i18n';
import { TOUR, tourTargets, type TourTarget } from './tourTargets';

const FOCUS = { padding: 0.3, maxZoom: 1, duration: 320 };

interface Toured extends CoachMark { nodes: string[] }
const selectorOf = (target: TourTarget): string | null => (target ? `.react-flow__node[data-id="${'node' in target ? target.node : target.line.from}"]` : null);
const nodesOf = (target: TourTarget): string[] => (!target ? [] : 'node' in target ? [target.node] : [target.line.from, target.line.to]);

export function PipelineTour({ graph, within, onEnd }: { graph: Pick<PipelineGraph, 'stages' | 'edges'>; within: RefObject<HTMLElement | null>; onEnd: () => void }) {
  const words = useT().coach.pipeline;
  const { fitView } = useReactFlow();
  const { x, y, zoom } = useViewport();
  const marks = useMemo<Toured[]>(() => {
    const targets = tourTargets(graph);
    return TOUR.map((stop) => ({ id: stop, target: selectorOf(targets[stop]), nodes: nodesOf(targets[stop]), title: words[stop].title, body: words[stop].body }));
  }, [graph, words]);
  const show = useCallback((mark: CoachMark) => {
    const ids = marks.find((one) => one.id === mark.id)?.nodes ?? [];
    void fitView({ ...FOCUS, ...(ids.length ? { nodes: ids.map((id) => ({ id })) } : {}) });
  }, [marks, fitView]);
  return <CoachMarks marks={marks} within={within} stamp={`${x} ${y} ${zoom}`} onShow={show} onEnd={onEnd} />;
}
