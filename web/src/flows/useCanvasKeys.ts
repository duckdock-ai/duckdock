import { useEffect, useRef } from 'react';
import { canTurnOff } from '../../../server/src/shapes/performers.shared';
import { stepType } from '../platform/api';
import { isStage } from './Flow';
import { clipOf, clipText } from './flowClipboard';
import { GRID } from './flowLayout';
import type { FlowEditor } from './useFlowEditor';

const FAR = 5;
const PASTE_SHIFT = 2 * GRID;
const ARROWS: Record<string, { x: number; y: number }> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

export interface CanvasActions { editor: FlowEditor; active: boolean; openPanel: () => void; closePanel: () => void; rename: (id: string) => void; pick: () => void; sticky: () => void; group: () => void; ungroup: () => void }

const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
const elsewhere = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest('[role="dialog"], dialog, .step-panel, .step-picker');

function withModifier(e: KeyboardEvent, now: CanvasActions) {
  const key = e.key.toLowerCase();
  if (key === 's') { e.preventDefault(); now.editor.save(); return; }
  if (typing(e.target)) return;
  if (key === 'z') { e.preventDefault(); if (e.shiftKey) now.editor.history.redo(); else now.editor.history.undo(); }
  else if (key === 'd' && now.editor.selected) { e.preventDefault(); now.editor.duplicate(now.editor.selected); }
  else if (key === 'g') { e.preventDefault(); if (e.shiftKey) now.ungroup(); else now.group(); }
}

function plain(e: KeyboardEvent, now: CanvasActions) {
  const { editor } = now;
  const one = editor.selected;
  const arrow = ARROWS[e.key];
  if (arrow) { e.preventDefault(); const by = e.shiftKey ? GRID * FAR : GRID; editor.nudge({ x: arrow.x * by, y: arrow.y * by }); return; }
  if (e.key === 'Escape') { now.closePanel(); return; }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); editor.removeSelected(); return; }
  if (e.key === 'Enter' && one) { e.preventDefault(); now.openPanel(); return; }
  if (e.key === 'F2' && one) { e.preventDefault(); now.rename(one.id); return; }
  const key = e.key.toLowerCase();
  if (key === 's' && e.shiftKey) { e.preventDefault(); now.sticky(); return; }
  if (key === 'n') { e.preventDefault(); now.pick(); return; }
  if (key === 'd') {
    const ids = editor.nodes.filter((n) => isStage(n) && n.selected && canTurnOff(stepType(n.data.kind))).map((n) => n.id);
    if (ids.length) { e.preventDefault(); editor.toggleOff(ids); }
  }
}

export function useCanvasKeys(actions: CanvasActions) {
  const keys = useRef(actions);
  useEffect(() => { keys.current = actions; });
  useEffect(() => {
    let pasted = 0;
    const onKey = (e: KeyboardEvent) => {
      if (!keys.current.active) return;
      if (e.metaKey || e.ctrlKey) { withModifier(e, keys.current); return; }
      if (e.altKey || e.defaultPrevented || typing(e.target) || elsewhere(e.target)) return;
      plain(e, keys.current);
    };
    const onCopy = (e: ClipboardEvent) => {
      if (!keys.current.active || typing(e.target) || elsewhere(e.target)) return;
      const text = clipText({ nodes: keys.current.editor.nodes, edges: keys.current.editor.edges });
      if (!text || !e.clipboardData) return;
      e.preventDefault();
      e.clipboardData.setData('text/plain', text);
      pasted = 0;
    };
    const onPaste = (e: ClipboardEvent) => {
      if (!keys.current.active || typing(e.target) || elsewhere(e.target)) return;
      const clip = clipOf(e.clipboardData?.getData('text/plain') ?? '');
      if (!clip) return;
      e.preventDefault();
      pasted += 1;
      keys.current.editor.paste(clip, { x: PASTE_SHIFT * pasted, y: PASTE_SHIFT * pasted });
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('copy', onCopy);
    window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('copy', onCopy); window.removeEventListener('paste', onPaste); };
  }, []);
}
