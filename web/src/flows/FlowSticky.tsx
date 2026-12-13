import { createContext, useContext, useState } from 'react';
import { Markdown } from '@astryxdesign/core/Markdown';
import { TextArea } from '@astryxdesign/core/TextArea';
import { NodeResizer, type Node, type NodeProps } from '@xyflow/react';
import { MAX_CANVAS_NOTE_CHARS, NOTE_COLORS, type NoteColor } from '../../../server/src/shapes/pipeline.shared';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';

export type StickyData = { text: string; color: NoteColor };
export type StickyNode = Node<StickyData, 'sticky'>;
export const STICKY = { width: 240, height: 160, minWidth: 150, minHeight: 80, behind: -1 } as const;

export interface StickyActions {
  change: (id: string, patch: Partial<StickyData>) => void;
  remove: (id: string) => void;
  editing: string | null;
  edit: (id: string | null) => void;
  resizing: () => void;
}
export const StickyContext = createContext<StickyActions | null>(null);

function StickyEditor({ id, text, actions }: { id: string; text: string; actions: StickyActions }) {
  const t = useT();
  const [value, setValue] = useState(text);
  const done = () => { if (value !== text) actions.change(id, { text: value }); actions.edit(null); };
  return (
    <span className="sticky-edit nodrag nopan nowheel" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') done(); }}>
      <TextArea label={t.canvas.stickyText} isLabelHidden hasAutoFocus value={value} htmlMaxLength={MAX_CANVAS_NOTE_CHARS} onChange={setValue} onBlur={done} containerClassName="sticky-field" controlClassName="sticky-control" />
      <small>{t.canvas.markdownHint}</small>
    </span>
  );
}

function StickyTools({ id, color, actions }: { id: string; color: NoteColor; actions: StickyActions }) {
  const t = useT();
  const [colors, setColors] = useState(false);
  return (
    <span className="step-tools sticky-tools nodrag nopan" role="toolbar" aria-label={t.canvas.stickyTools} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {colors && NOTE_COLORS.map((one) => (
        <button key={one} type="button" className={`sticky-swatch c-${one}${one === color ? ' on' : ''}`} aria-label={t.canvas.noteColors[one]} aria-pressed={one === color} onClick={() => { actions.change(id, { color: one }); setColors(false); }} />
      ))}
      <button type="button" className="icon-btn tip above" aria-label={t.canvas.changeColor} aria-expanded={colors} onClick={() => setColors(!colors)}><NavIcon name="customize" /></button>
      <button type="button" className="icon-btn tip above" aria-label={t.canvas.editSticky} onClick={() => actions.edit(id)}><NavIcon name="edit" /></button>
      <button type="button" className="icon-btn tip above" aria-label={t.canvas.removeSticky} onClick={() => actions.remove(id)}><NavIcon name="trash" /></button>
    </span>
  );
}

export function StickyView({ id, data, selected }: NodeProps<StickyNode>) {
  const actions = useContext(StickyContext);
  const editing = actions?.editing === id;
  return (
    <div className={`sticky c-${data.color}${selected ? ' selected' : ''}${editing ? ' editing' : ''}`} onDoubleClick={(e) => { if (!actions) return; e.stopPropagation(); actions.edit(id); }}>
      {actions && <NodeResizer isVisible={!!selected} minWidth={STICKY.minWidth} minHeight={STICKY.minHeight} lineClassName="sticky-resize-line" handleClassName="sticky-resize-handle" onResizeStart={actions.resizing} />}
      {actions && !editing && <StickyTools id={id} color={data.color} actions={actions} />}
      {editing && actions ? <StickyEditor id={id} text={data.text} actions={actions} /> : <span className="sticky-text"><Markdown density="compact">{data.text}</Markdown></span>}
    </div>
  );
}
