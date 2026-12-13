import { useCallback, useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import { outcomesOf } from '../../../server/src/shapes/outcomes.shared';
import { PASS, START, stepType, type Point } from '../platform/api';
import { useT } from '../platform/i18n';
import { isStage, outcomeText } from './Flow';
import { clearedFor, freeSpot } from './flowGraph';
import { COLUMN, INPUT_TOP, STEP_WIDTH } from './flowLayout';
import type { PickerAsk } from './StepPicker';
import type { FlowEditor } from './useFlowEditor';

const GAP = COLUMN - STEP_WIDTH;
const HALF = 2;

export function useCanvasPicker(editor: FlowEditor, onPicked: () => void) {
  const t = useT();
  const { screenToFlowPosition, flowToScreenPosition } = useReactFlow();
  const [ask, setRawAsk] = useState<PickerAsk | null>(null);
  const setAsk = (next: PickerAsk) => setRawAsk({ ...next, onPick: (step) => { next.onPick(step); onPicked(); } });
  const close = useCallback(() => setRawAsk(null), []);

  const afterText = (source: string, on: string) => { const node = editor.nodes.find((n) => n.id === source); return t.canvas.afterStep(node && isStage(node) ? node.data.name : t.flow.start, outcomeText(t, on)); };
  const fromOutcome = (source: string, on: string, at: Point) => {
    const node = editor.nodes.find((n) => n.id === source);
    if (!node) return;
    const handle = screenToFlowPosition(at);
    const wanted = { x: node.position.x + (node.measured?.width ?? STEP_WIDTH) + GAP, y: handle.y - INPUT_TOP };
    const place = freeSpot(clearedFor(editor.nodes, wanted), wanted);
    setAsk({ at, title: source === START ? t.canvas.firstStep : t.canvas.whatNext, ...(source === START ? {} : { context: afterText(source, on) }), onPick: (step) => editor.addAt(step, place, { source, on }) });
  };
  const atPoint = (at: Point, from?: { source: string; on: string }) => {
    const spot = screenToFlowPosition(at);
    setAsk({ at, title: from?.source === START ? t.canvas.firstStep : t.canvas.whatNext, ...(from && from.source !== START ? { context: afterText(from.source, from.on) } : {}), onPick: (step) => editor.addAt(step, freeSpot(editor.nodes, { x: spot.x, y: spot.y - INPUT_TOP }), from) });
  };
  const onEdge = (edgeId: string, at: Point) => setAsk({ at, title: t.canvas.whatNext, context: t.flow.insertHere, onPick: (step) => editor.insertOn(edgeId, step) });
  const forKey = () => {
    const one = editor.selected;
    if (one) {
      const outs = outcomesOf(stepType(one.data.kind)?.outcomes, one.data).map((o) => o.id);
      const on = outs.find((id) => !editor.edges.some((e) => e.id === `${one.id}:${id}`)) ?? PASS;
      fromOutcome(one.id, on, flowToScreenPosition({ x: one.position.x + (one.measured?.width ?? STEP_WIDTH), y: one.position.y + INPUT_TOP }));
      return;
    }
    const box = document.querySelector('.canvas')?.getBoundingClientRect();
    atPoint(box ? { x: box.left + box.width / HALF, y: box.top + box.height / HALF } : { x: 0, y: 0 });
  };
  return { ask, close, fromOutcome, atPoint, onEdge, forKey };
}
export type CanvasPicker = ReturnType<typeof useCanvasPicker>;
