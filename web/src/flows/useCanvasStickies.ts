import { useState } from 'react';
import { useReactFlow } from '@xyflow/react';
import type { Point } from '../platform/api';
import { useT } from '../platform/i18n';
import { STICKY, type StickyActions } from './FlowSticky';
import type { FlowEditor } from './useFlowEditor';

const HALF = 2;

export function useCanvasStickies(editor: FlowEditor) {
  const t = useT();
  const { screenToFlowPosition } = useReactFlow();
  const [editing, setEditing] = useState<string | null>(null);
  const add = (at?: Point) => {
    const box = document.querySelector('.canvas')?.getBoundingClientRect();
    const spot = screenToFlowPosition(at ?? (box ? { x: box.left + box.width / HALF, y: box.top + box.height / HALF } : { x: 0, y: 0 }));
    const wanted = at ? spot : { x: spot.x - STICKY.width / HALF, y: spot.y - STICKY.height / HALF };
    editor.addSticky(wanted, t.canvas.stickyDefault);
  };
  const actions: StickyActions = { change: editor.patchSticky, remove: editor.removeSticky, editing, edit: setEditing, resizing: editor.history.commit };
  return { add, actions };
}
export type CanvasStickies = ReturnType<typeof useCanvasStickies>;
