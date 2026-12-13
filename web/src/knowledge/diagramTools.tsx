import { useEffect, useState } from 'react';
import { NodeToolbar, Panel, Position, useInternalNode, useViewport, useViewportStore, ViewportPortal } from '@xyflow/react';
import { Button } from '@astryxdesign/core/Button';
import { PLAIN_SHAPE, TONES, type Diagram, type Shape, type Tone } from '../../../server/src/knowledge/diagram.shared';
import { useT } from '../platform/i18n';
import { SELECT_KEY, SHORTCUTS, shownCombo, TOOL_KEYS, type Act, type Guides, type Tool } from './diagramDrawn';
import type { Point } from './diagramLayout';
import { ShapeRow, ShapeSign, Sign, SIGNS } from './diagramShapes';
import { NameBox, ToneRow } from './diagramViews';
import type { Edit } from './useDiagram';

const TOOLS_GAP = 12;
const THIRD = 3;
const HALF = 2;

interface SelectionBarProps { diagram: Diagram; ids: string[]; show: boolean; edit: Edit; run: (act: Act) => void; onMark: (n: number) => void }
export function SelectionBar({ diagram, ids, show, edit, run, onMark }: SelectionBarProps) {
  const t = useT();
  const titled = diagram.items.filter((i) => ids.includes(i.id) && i.kind !== 'entry').map((i) => i.id);
  const blocks = diagram.items.filter((i) => ids.includes(i.id) && i.kind === 'block');
  const shapes = new Set(blocks.map((i) => i.shape ?? PLAIN_SHAPE));
  const shape = shapes.size === 1 ? [...shapes][0] : undefined;
  const [shaping, setShaping] = useState(false);
  const first = useInternalNode(ids[0] ?? '');
  const view = useViewport();
  const width = useViewportStore((s) => s.width);
  const middle = first ? (first.internals.positionAbsolute.x + (first.measured.width ?? 0) / HALF) * view.zoom + view.x : width / HALF;
  const align = ids.length !== 1 ? 'center' : middle < width / THIRD ? 'start' : middle > width - width / THIRD ? 'end' : 'center';
  const reshape = (next: Shape) => { setShaping(false); void edit(blocks.map((i) => ({ op: 'change', id: i.id, shape: next }))); };
  const tones = new Set(diagram.items.filter((i) => titled.includes(i.id)).map((i) => i.tone));
  const itemsOf = (n: number) => diagram.marks.find((k) => k.n === n)?.items ?? [];
  const holds = (n: number) => titled.every((id) => itemsOf(n).includes(id));
  const toggle = (n: number) => void edit([{ op: 'mark', n, items: holds(n) ? itemsOf(n).filter((id) => !titled.includes(id)) : [...new Set([...itemsOf(n), ...titled])] }]);
  const fresh = () => { const n = Math.max(0, ...diagram.marks.map((k) => k.n)) + 1; void edit([{ op: 'mark', n, text: t.diagram.freshMark, items: titled }]); onMark(n); };
  return (
    <NodeToolbar nodeId={ids} isVisible={show} position={Position.Top} align={align} offset={TOOLS_GAP} className="dg-tools">
      {blocks.length > 0 && blocks.length === ids.length && <button type="button" className={`dg-sign${shaping ? ' on' : ''}`} title={t.diagram.shape} aria-label={t.diagram.shape} aria-expanded={shaping} onClick={() => setShaping((open) => !open)}><ShapeSign shape={shape ?? PLAIN_SHAPE} /></button>}
      {shaping && blocks.length > 0 && <div className="dg-flyout under"><ShapeRow value={shape} onPick={reshape} /></div>}
      {titled.length > 0 && <ToneRow value={tones.size === 1 ? [...tones][0] : undefined} onPick={(tone) => void edit(titled.map((id) => ({ op: 'change', id, tone })))} />}
      {titled.length > 0 && (
        <div className="dg-marks" role="group" aria-label={t.diagram.marks}>
          {diagram.marks.map((k) => <button key={k.n} type="button" className={`dg-badge${holds(k.n) ? ' on' : ''}`} title={k.text} aria-pressed={holds(k.n)} onClick={() => toggle(k.n)}>{k.n}</button>)}
          <button type="button" className="dg-badge" title={t.diagram.addMark} aria-label={t.diagram.addMark} onClick={fresh}>+</button>
        </div>
      )}
      {ids.length > 1 && <Button size="sm" variant="ghost" label={t.diagram.keys.group} onClick={() => run('group')} />}
      <Button size="sm" variant="ghost" label={t.diagram.keys.duplicate} onClick={() => run('duplicate')} />
      <Button size="sm" variant="ghost" label={t.diagram.remove} onClick={() => run('remove')} />
    </NodeToolbar>
  );
}

export type LegendAt = { tone: Tone } | { mark: number } | null;
interface LegendProps { diagram: Diagram; edit: Edit | undefined; all: boolean; at: LegendAt; setAt: (at: LegendAt) => void }
export function Legend({ diagram, edit, all, at, setAt }: LegendProps) {
  const t = useT();
  const inUse = (tone: Tone) => diagram.items.some((i) => i.tone === tone) || diagram.links.some((l) => l.tone === tone);
  const tones = TONES.filter((tone) => diagram.keys[tone] !== undefined || (all && inUse(tone)));
  const marks = [...diagram.marks].sort((a, b) => a.n - b.n);
  if (!tones.length && !marks.length) return all ? <div className="dg-legend"><span className="dg-hint">{t.diagram.noTones}</span></div> : null;
  const said = (ops: Parameters<Edit>[0]) => { setAt(null); void edit?.(ops); };
  return (
    <div className="dg-legend" role="group" aria-label={t.diagram.legend}>
      {tones.map((tone) => (at && 'tone' in at && at.tone === tone
        ? <span key={tone} className="dg-legend-row"><span className={`dg-tone tone-${tone}`} /><NameBox className="" label={t.diagram.tones[tone]} value={diagram.keys[tone] ?? ''} onDone={(text) => (text === null || text.trim() === (diagram.keys[tone] ?? '') ? setAt(null) : said([{ op: 'key', tone, text: text.trim() || null }]))} /></span>
        : <button key={tone} type="button" className="dg-legend-row" disabled={!edit} onClick={() => setAt({ tone })}><span className={`dg-tone tone-${tone}`} /><span>{diagram.keys[tone] || t.diagram.nameTone(t.diagram.tones[tone])}</span></button>))}
      {marks.map((k) => (at && 'mark' in at && at.mark === k.n
        ? <span key={k.n} className="dg-legend-row"><b className="dg-badge">{k.n}</b><NameBox className="" label={t.diagram.markText(k.n)} value={k.text} onDone={(text) => (text?.trim() && text.trim() !== k.text ? said([{ op: 'mark', n: k.n, text: text.trim() }]) : setAt(null))} /></span>
        : (
          <span key={k.n} className="dg-legend-row">
            <button type="button" className="dg-legend-row" disabled={!edit} onClick={() => setAt({ mark: k.n })}><b className="dg-badge">{k.n}</b><span>{k.text}</span></button>
            {edit && <button type="button" className="dg-legend-drop" title={t.diagram.remove} aria-label={`${t.diagram.remove}: ${t.diagram.markText(k.n)}`} onClick={() => said([{ op: 'unmark', n: k.n }])}>×</button>}
          </span>
        )))}
    </div>
  );
}

export function KeysHelp({ editable }: { editable: boolean }) {
  const t = useT();
  const mac = navigator.platform.toLowerCase().includes('mac');
  const acts = [...new Set(SHORTCUTS.filter((s) => editable || s.reads).map((s) => s.act))];
  return (
    <Panel position="top-right" className="dg-help">
      <dl>
        {[...(editable ? t.diagram.gestures : []), ...t.diagram.views].map((g) => <div key={g.how}><dt>{g.how}</dt><dd>{g.what}</dd></div>)}
        <div><dt>{SELECT_KEY.toUpperCase()}</dt><dd>{t.diagram.tools.select}</dd></div>
        {editable && TOOL_KEYS.map((k) => <div key={k.combo}><dt>{k.combo.toUpperCase()}</dt><dd>{k.tool.shape ? t.diagram.shapes[k.tool.shape] : t.diagram.add[k.tool.kind]}</dd></div>)}
        {acts.map((act) => <div key={act}><dt>{SHORTCUTS.filter((s) => s.act === act).map((s) => shownCombo(s.combo, mac)).join(' / ')}</dt><dd>{t.diagram.keys[act]}</dd></div>)}
      </dl>
    </Panel>
  );
}

interface PaletteProps { tool: Tool | null; setTool: (tool: Tool | null) => void; can: { undo: boolean; redo: boolean }; run: (act: Act) => void }
export function Palette({ tool, setTool, can, run }: PaletteProps) {
  const t = useT();
  const [shape, setShape] = useState<{ last: Shape; open: boolean }>({ last: PLAIN_SHAPE, open: false });
  const drawing = tool?.kind === 'block' && tool.shape !== 'text';
  const pick = (next: Tool | null) => { setShape((s) => ({ ...s, open: false })); setTool(next); };
  const plain: { kind: Tool['kind']; shape?: Shape; sign: string; label: string }[] = [
    { kind: 'note', sign: SIGNS.note, label: t.diagram.add.note }, { kind: 'block', shape: 'text', sign: SIGNS.text, label: t.diagram.shapes.text },
    { kind: 'group', sign: SIGNS.group, label: t.diagram.add.group }, { kind: 'entry', sign: SIGNS.entry, label: t.diagram.add.entry },
  ];
  const chosen = (kind: Tool['kind'], form: Shape | undefined) => tool?.kind === kind && tool.shape === form;
  return (
    <Panel position="top-left" className="dg-palette">
      <button type="button" className={`dg-sign${tool ? '' : ' on'}`} title={t.diagram.tools.select} aria-label={t.diagram.tools.select} aria-pressed={!tool} onClick={() => pick(null)}><Sign d={SIGNS.select} /></button>
      <button type="button" className={`dg-sign${drawing ? ' on' : ''}`} title={t.diagram.shape} aria-label={t.diagram.shape} aria-expanded={shape.open} onClick={() => { setShape((s) => ({ ...s, open: !s.open })); setTool({ kind: 'block', shape: shape.last }); }}><ShapeSign shape={shape.last} /></button>
      {shape.open && <div className="dg-flyout"><ShapeRow value={shape.last} without={['text']} onPick={(next) => { setShape({ last: next, open: false }); setTool({ kind: 'block', shape: next }); }} /></div>}
      {plain.map((p) => <button key={p.label} type="button" className={`dg-sign${chosen(p.kind, p.shape) ? ' on' : ''}`} title={p.label} aria-label={p.label} aria-pressed={chosen(p.kind, p.shape)} onClick={() => pick({ kind: p.kind, ...(p.shape ? { shape: p.shape } : {}) })}><Sign d={p.sign} /></button>)}
      <hr />
      <button type="button" className="dg-sign" title={t.diagram.keys.undo} aria-label={t.diagram.keys.undo} disabled={!can.undo} onClick={() => run('undo')}><Sign d={SIGNS.undo} /></button>
      <button type="button" className="dg-sign" title={t.diagram.keys.redo} aria-label={t.diagram.keys.redo} disabled={!can.redo} onClick={() => run('redo')}><Sign d={SIGNS.redo} /></button>
    </Panel>
  );
}

export interface MenuRow { label: string; run: () => void }
export function ContextMenu({ at, rows, onClose }: { at: Point; rows: MenuRow[]; onClose: () => void }) {
  useEffect(() => {
    window.addEventListener('pointerdown', onClose);
    window.addEventListener('keydown', onClose);
    return () => { window.removeEventListener('pointerdown', onClose); window.removeEventListener('keydown', onClose); };
  }, [onClose]);
  return (
    <div className="dg-menu" role="menu" style={{ left: at.x, top: at.y }} onPointerDown={(e) => e.stopPropagation()}>
      {rows.map((row) => <button key={row.label} type="button" role="menuitem" onClick={() => { onClose(); row.run(); }}>{row.label}</button>)}
    </div>
  );
}

export function GuideLines({ guides }: { guides: Guides }) {
  return (
    <ViewportPortal>
      {guides.xs.map((x) => <div key={`x${x}`} className="dg-guide upright" style={{ transform: `translateX(${x}px)` }} />)}
      {guides.ys.map((y) => <div key={`y${y}`} className="dg-guide level" style={{ transform: `translateY(${y}px)` }} />)}
    </ViewportPortal>
  );
}
