import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { BaseEdge, EdgeLabelRenderer, EdgeToolbar, getBezierPath, Handle, NodeResizeControl, NodeResizer, Position, useInternalNode, type EdgeProps, type NodeProps, type ResizeParams } from '@xyflow/react';
import { Button } from '@astryxdesign/core/Button';
import { TONES, type Tone } from '../../../server/src/knowledge/diagram.shared';
import { useT } from '../platform/i18n';
import type { DiagramNode, LinkEdge } from './diagramDrawn';
import type { Side } from './diagramLayout';
import { curveOf, labelSize, labelSpot } from './linkLabels';
import { ShapeBack } from './diagramShapes';
import type { Edit } from './useDiagram';

export interface Acts {
  editable: boolean;
  naming: string | null;
  name: (id: string) => void;
  rename: (id: string, text: string | null) => void;
  relabel: (id: string, text: string | null) => void;
  chooseLink: (id: string) => void;
  resize: (id: string, to: ResizeParams) => void;
  edit: Edit;
}
export const DiagramActs = createContext<Acts>({ editable: false, naming: null, name: () => undefined, rename: () => undefined, relabel: () => undefined, chooseLink: () => undefined, resize: () => undefined, edit: () => Promise.resolve() });

const ONE_WAY_LABEL = 0.5;
const TWO_WAY_LABEL = 0.25;
const TOOLS_RISE = 46;
const MIN_ITEM = { w: 60, h: 32 };
const MIN_FRAME = { w: 160, h: 90 };

export function NameBox({ value, label, className, onDone }: { value: string; label: string; className: string; onDone: (text: string | null) => void }) {
  const [text, setText] = useState(value);
  const box = useRef<HTMLTextAreaElement>(null);
  const over = useRef(false);
  useEffect(() => { box.current?.focus(); box.current?.select(); }, []);
  const done = (result: string | null) => { if (over.current) return; over.current = true; onDone(result); };
  return (
    <textarea
      ref={box} rows={1} aria-label={label} className={`dg-name nodrag nopan nowheel ${className}`} value={text}
      onChange={(e) => setText(e.target.value)} onBlur={() => done(text)} onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(text); } if (e.key === 'Escape') done(null); }}
    />
  );
}

export function ToneRow({ value, onPick }: { value: Tone | undefined; onPick: (tone: Tone | null) => void }) {
  const t = useT();
  return (
    <div className="dg-tones" role="group" aria-label={t.diagram.tone}>
      <button type="button" className={`dg-tone none${value ? '' : ' on'}`} aria-label={t.diagram.noTone} title={t.diagram.noTone} onClick={() => onPick(null)} />
      {TONES.map((tone) => <button key={tone} type="button" className={`dg-tone tone-${tone}${value === tone ? ' on' : ''}`} aria-label={t.diagram.tones[tone]} title={t.diagram.tones[tone]} onClick={() => onPick(tone)} />)}
    </div>
  );
}

const SIDES: [Side, Position][] = [['top', Position.Top], ['right', Position.Right], ['bottom', Position.Bottom], ['left', Position.Left]];
const Handles = ({ on }: { on: boolean }) => <>{SIDES.map(([side, position]) => <Handle key={side} id={side} type="source" position={position} isConnectable={on} />)}</>;
const Badges = ({ marks }: { marks: number[] }) => (marks.length ? <span className="dg-badges">{marks.map((n) => <b key={n} className="dg-badge">{n}</b>)}</span> : null);

function ItemView({ id, data, isConnectable, selected }: NodeProps<DiagramNode>) {
  const t = useT();
  const acts = useContext(DiagramActs);
  const { item, marks } = data;
  return (
    <div className={`dg-node ${item.kind}${item.shape ? ` shape-${item.shape}` : ''}${item.tone ? ` tone-${item.tone}` : ''}`}>
      <NodeResizer isVisible={acts.editable && !!selected} minWidth={MIN_ITEM.w} minHeight={MIN_ITEM.h} lineClassName="dg-size-line" handleClassName="dg-size-grip" onResizeEnd={(_e, to) => acts.resize(id, to)} />
      <ShapeBack shape={item.shape} />
      <Handles on={isConnectable} />
      {acts.naming === id ? <NameBox className="dg-title" label={t.diagram.kinds[item.kind]} value={item.title} onDone={(text) => acts.rename(id, text)} /> : <span className="dg-title">{item.title}</span>}
      <Badges marks={marks} />
    </div>
  );
}
function FrameView({ id, data, isConnectable, selected }: NodeProps<DiagramNode>) {
  const t = useT();
  const acts = useContext(DiagramActs);
  const { item, marks } = data;
  return (
    <div className={`dg-frame${item.tone ? ` tone-${item.tone}` : ''}`}>
      {acts.editable && selected && <NodeResizeControl position="bottom-right" className="dg-size-grip corner" minWidth={MIN_FRAME.w} minHeight={MIN_FRAME.h} onResizeEnd={(_e, to) => acts.resize(id, to)} />}
      <Handles on={isConnectable} />
      {acts.naming === id
        ? <NameBox className="dg-frame-title" label={t.diagram.kinds.group} value={item.title} onDone={(text) => acts.rename(id, text)} />
        : <span className="dg-frame-title" onDoubleClick={(e) => { if (acts.editable) { e.stopPropagation(); acts.name(id); } }}>{item.title}</span>}
      <Badges marks={marks} />
    </div>
  );
}
function EntryView({ data, isConnectable }: NodeProps<DiagramNode>) {
  return <div className="dg-entry" title={data.item.title}><Handles on={isConnectable} /></div>;
}

function LinkLabel({ id, link, at, selected }: { id: string; link: { label: string; tone?: Tone }; at: { transform: string }; selected: boolean }) {
  const acts = useContext(DiagramActs);
  if (!link.label) return null;
  return <button type="button" className={`dg-label nodrag nopan${link.tone ? ` tone-${link.tone}` : ''}${selected ? ' on' : ''}`} style={at} onClick={() => acts.chooseLink(id)} onDoubleClick={(e) => { if (acts.editable) { e.stopPropagation(); acts.name(id); } }}>{link.label}</button>;
}

function LinkView({ id, source, target, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerEnd, selected }: EdgeProps<LinkEdge>) {
  const t = useT();
  const acts = useContext(DiagramActs);
  const sourceNode = useInternalNode(source);
  const targetNode = useInternalNode(target);
  const endChosen = !!sourceNode?.selected || !!targetNode?.selected;
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const link = data?.link;
  if (!link) return <BaseEdge path={path} />;
  const curve = curveOf(path);
  const spot = curve ? labelSpot(curve, labelSize(link.label), data.around, data.met ? TWO_WAY_LABEL : ONE_WAY_LABEL) : { x: labelX, y: labelY };
  const { x, y } = spot;
  const naming = acts.naming === id;
  const at = { transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` };
  const shown = !link.weight || !!selected || endChosen;
  const ends = { from: link.from, to: link.to };
  return (
    <>
      <BaseEdge path={path} {...(markerEnd ? { markerEnd } : {})} {...(link.weight ? { className: `dg-weight-${link.weight}` } : {})} />
      {link.weight && link.label && <path d={path} className="dg-link-hint"><title>{link.label}</title></path>}
      <EdgeLabelRenderer>
        {naming && <span className="dg-label naming" style={at}><NameBox className="" label={t.diagram.link} value={link.label} onDone={(text) => acts.relabel(id, text)} /></span>}
        {!naming && shown && <LinkLabel id={id} link={link} at={at} selected={!!selected} />}
      </EdgeLabelRenderer>
      <EdgeToolbar edgeId={id} x={x} y={Math.min(sourceY, targetY, y) - TOOLS_RISE} isVisible={acts.editable && !!selected && !naming} className="dg-tools">
        <ToneRow value={link.tone} onPick={(tone) => void acts.edit([{ op: 'link', ...ends, tone }])} />
        <Button size="sm" variant="ghost" label={t.diagram.link} onClick={() => acts.name(id)} />
        <Button size="sm" variant="ghost" label={t.diagram.remove} onClick={() => void acts.edit([{ op: 'unlink', ...ends }])} />
      </EdgeToolbar>
    </>
  );
}

export const nodeTypes = { item: ItemView, frame: FrameView, entry: EntryView };
export const edgeTypes = { link: LinkView };
