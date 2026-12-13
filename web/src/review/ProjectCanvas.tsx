import { useEffect, useMemo, useRef, useState } from 'react';
import { Handle, Position, useReactFlow, useViewportStore, type Node, type NodeProps } from '@xyflow/react';
import { areaOf } from '../../../server/src/models/codeMap.shared';
import { CHANGE, FINDING, PLANNED, type ChangedUnit, type CodeUnit, type ProjectGraph } from '../../../server/src/models/codeGraph.shared';
import { NavIcon } from '../platform/icons';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { useT, type Dict } from '../platform/i18n';
import { pointAt } from '../platform/point';
import { BOX, measurer, STATE_FONT, type Arrow, type Laid, type Size } from './chartLayout';
import { layOutMap, type AreaCache, type Link, type MapArea, type MapInput } from './mapLayout';
import { boundsOf, CARD, CodeCanvas, dimmed, edgesOf, flipped, Frame, Opening, placing, READABLE, sizeOf, UnitCard, type Drawing, type FrameNode, type UnitNode, type UnitWords } from './codeCards';

export const AREA = 'area:';
export const FILE = 'file:';
export interface MapView { opened: Set<string>; picked: string | null; aim: string | null }
export const CLOSED: MapView = { opened: new Set(), picked: null, aim: null };
export const DETAIL = { areas: 'areas', files: 'files', all: 'all' } as const;
type Detail = (typeof DETAIL)[keyof typeof DETAIL];
const isDetail = (value: string): value is Detail => Object.values<string>(DETAIL).includes(value);
function openedAt(graph: ProjectGraph, detail: Detail): Set<string> {
  if (detail === DETAIL.areas) return new Set();
  const areas = graph.units.map((unit) => areaOf(unit.file).id);
  return new Set(detail === DETAIL.files ? areas : [...areas, ...graph.units.map((unit) => unit.file)]);
}
function detailOf(index: Index, opened: Set<string>): Detail | '' {
  if (!opened.size) return DETAIL.areas;
  const areas = [...index.areas.keys()].every((id) => opened.has(id));
  const files = [...index.files.keys()].filter((file) => opened.has(file)).length;
  if (areas && !files) return DETAIL.files;
  return areas && files === index.files.size ? DETAIL.all : '';
}

const WHOLE_FROM = 0.3;
const AIM_MS = 350;
const AIM_IN = { x: 420, y: 240 };
const WEIGHT = { some: 5, many: 20 };
const LINK = '→';
const PILE: Size = { width: CARD.narrow, height: CARD.head + CARD.line * 2 + CARD.foot };

interface AreaInfo { id: string; group: string; name: string; files: Set<string>; units: number }
interface Index { areas: Map<string, AreaInfo>; files: Map<string, CodeUnit[]>; areaOfUnit: Map<string, string>; fileOfUnit: Map<string, string>; loops: Map<string, number> }
function indexOf(graph: ProjectGraph): Index {
  const index: Index = { areas: new Map(), files: new Map(), areaOfUnit: new Map(), fileOfUnit: new Map(), loops: new Map() };
  for (const unit of graph.units) {
    const at = areaOf(unit.file);
    const area = index.areas.get(at.id) ?? { ...at, files: new Set<string>(), units: 0 };
    area.files.add(unit.file);
    area.units += 1;
    index.areas.set(at.id, area);
    index.files.set(unit.file, [...(index.files.get(unit.file) ?? []), unit]);
    index.areaOfUnit.set(unit.id, at.id);
    index.fileOfUnit.set(unit.id, unit.file);
  }
  for (const finding of graph.findings) if (finding.kind === FINDING.loop) for (const id of finding.ids) index.loops.set(id, (index.loops.get(id) ?? 0) + 1);
  return index;
}

function drawnId(unit: string, index: Index, opened: Set<string>): string {
  const area = index.areaOfUnit.get(unit) ?? '';
  const file = index.fileOfUnit.get(unit) ?? '';
  if (!opened.has(area)) return AREA + area;
  return opened.has(file) ? unit : FILE + file;
}

const asChanged = (unit: CodeUnit): ChangedUnit => ({ ...unit, change: CHANGE.same, patch: [], planned: PLANNED.none, why: '', proof: null });

function areaPart(area: AreaInfo, index: Index, opened: Set<string>, links: Link[]): MapArea {
  const files = [...area.files].sort();
  const base = { id: AREA + area.id, label: area.id, links };
  if (!opened.has(area.id)) return { ...base, closed: PILE, leaves: [], inners: [] };
  return {
    ...base, closed: null,
    leaves: files.filter((file) => !opened.has(file)).map((file) => ({ id: FILE + file, size: PILE })),
    inners: files.filter((file) => opened.has(file)).map((file) => ({ id: FILE + file, label: file, leaves: (index.files.get(file) ?? []).map((unit) => ({ id: unit.id, size: sizeOf(asChanged(unit), false) })) })),
  };
}

interface Shape { graph: ProjectGraph; index: Index; opened: Set<string> }
interface Built { laid: Laid; counts: Map<string, number> }
function mapOf({ graph, index, opened }: Shape): { input: MapInput; counts: Map<string, number> } {
  const counts = new Map<string, number>();
  const inside = new Map<string, Link[]>();
  const across: Link[] = [];
  for (const use of graph.uses) {
    const from = drawnId(use.from, index, opened);
    const to = drawnId(use.to, index, opened);
    if (from === to) continue;
    const key = from + LINK + to;
    const seen = counts.has(key);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (seen) continue;
    const area = index.areaOfUnit.get(use.from) ?? '';
    if (area === index.areaOfUnit.get(use.to)) inside.set(area, [...(inside.get(area) ?? []), { from, to }]);
    else across.push({ from: AREA + area, to: AREA + (index.areaOfUnit.get(use.to) ?? '') });
  }
  const areaKeys = new Set(across.map((link) => link.from + LINK + link.to));
  const links = [...areaKeys].map((key) => { const [from = '', to = ''] = key.split(LINK); return { from, to }; });
  const groups = [...new Set([...index.areas.values()].map((area) => area.group))].sort().map((group) => ({
    name: group,
    areas: [...index.areas.values()].filter((area) => area.group === group).map((area) => areaPart(area, index, opened, inside.get(area.id) ?? [])),
  }));
  return { input: { groups, links }, counts: areaCounts(counts, index, opened) };
}
function areaCounts(counts: Map<string, number>, index: Index, opened: Set<string>): Map<string, number> {
  const out = new Map(counts);
  for (const [key, count] of counts) {
    const [from = '', to = ''] = key.split(LINK);
    const a = AREA + areaOfDrawn(from, index);
    const b = AREA + areaOfDrawn(to, index);
    if (a !== b && (opened.has(a.slice(AREA.length)) || opened.has(b.slice(AREA.length)))) out.set(a + LINK + b, (out.get(a + LINK + b) ?? 0) + count);
  }
  return out;
}
function areaOfDrawn(id: string, index: Index): string {
  if (id.startsWith(AREA)) return id.slice(AREA.length);
  if (id.startsWith(FILE)) return areaOf(id.slice(FILE.length)).id;
  return index.areaOfUnit.get(id) ?? '';
}

function useLaid(shape: Shape): Built | null {
  const [got, setGot] = useState<{ of: Shape; built: Built } | null>(null);
  const cache = useRef<{ graph: ProjectGraph; areas: AreaCache } | null>(null);
  useEffect(() => {
    let current = true;
    if (cache.current?.graph !== shape.graph) cache.current = { graph: shape.graph, areas: new Map() };
    const { input, counts } = mapOf(shape);
    const measure = measurer(getComputedStyle(document.body).fontFamily);
    void layOutMap(input, (label) => measure(label, STATE_FONT), cache.current.areas).then((laid) => { if (current) setGot({ of: shape, built: { laid, counts } }); });
    return () => { current = false; };
  }, [shape]);
  return got?.of === shape ? got.built : null;
}

type PileNode = Node<{ title: string; about: string; warn: string; open: string; ask: string; onOpen: () => void; onAsk: () => void }, 'pile'>;
function PileCard({ data }: NodeProps<PileNode>) {
  return (
    <div className={`cc-unit cc-pile${data.warn ? ' warned' : ''}`}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <header>
        <span className="cc-name">{data.title}</span>
        <button type="button" className="cc-ask nodrag" aria-label={data.ask} title={data.ask} onClick={(e) => { e.stopPropagation(); data.onAsk(); }}><NavIcon name="chat" /></button>
        <button type="button" className="cc-open nodrag" aria-label={data.open} title={data.open} onClick={(e) => { e.stopPropagation(); data.onOpen(); }}><NavIcon name="expand" /></button>
      </header>
      <div className="cc-why">{data.about}</div>
      <div className="cc-why cc-warn">{data.warn}</div>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}
const nodeTypes = { unit: UnitCard, pile: PileCard, frame: Frame };
type Drawn = UnitNode | PileNode | FrameNode;

interface Acts { open: (id: string) => void; ask: (id: string, title: string) => void }
function nodesOf(shape: Shape, laid: Laid, t: Dict, acts: Acts): Drawn[] {
  const { index } = shape;
  const units = new Map(shape.graph.units.map((unit) => [unit.id, unit]));
  const words: UnitWords = { more: t.review.codeMore, less: t.review.codeLess, why: t.review.planWhy, ask: t.review.askAgent, top: t.review.topLevel, proof: t.review.proof };
  const nodes: Drawn[] = [];
  const pile = (id: string, title: string, about: string, warn: string) => ({ type: 'pile' as const, data: { title, about, warn, open: t.review.openBox, ask: t.review.askAgent, onOpen: () => acts.open(id), onAsk: () => acts.ask(id, title) } });
  for (const { box, frame, at } of placing(laid)) {
    const name = box.lines[0] ?? '';
    const unit = units.get(box.id);
    const area = index.areas.get(box.id.slice(AREA.length));
    const file = box.id.slice(FILE.length);
    if (frame) nodes.push({ ...at, type: 'frame', selectable: false, data: { label: name, folded: false, fold: t.review.foldBox, unfold: t.review.openBox, onFold: box.kind === BOX.parent ? () => acts.open(name) : null } });
    else if (unit) nodes.push({ ...at, type: 'unit', data: { unit: asChanged(unit), open: false, words, onToggle: () => undefined, onAsk: (u) => acts.ask(u.id, u.name || t.review.topLevel) } });
    else if (box.id.startsWith(AREA) && area) nodes.push({ ...at, ...pile(area.id, area.name, t.review.areaAbout(area.files.size, area.units), index.loops.has(area.id) ? t.review.areaLoops(index.loops.get(area.id) ?? 0) : '') });
    else if (box.id.startsWith(FILE)) nodes.push({ ...at, ...pile(file, file.split('/').at(-1) ?? file, t.review.fileAbout(index.files.get(file)?.length ?? 0), '') });
  }
  return nodes;
}

const INK = { mutual: 'var(--color-text-error)', out: 'var(--color-text-yellow)', into: 'var(--color-text-blue)', beside: 'var(--color-border-emphasized)' };
function drawingOf(counts: Map<string, number>, picked: string | null): (arrow: Arrow) => Drawing {
  return (arrow) => {
    const count = counts.get(arrow.from + LINK + arrow.to) ?? 1;
    const weight = count >= WEIGHT.many ? ' w3' : count >= WEIGHT.some ? ' w2' : '';
    const kind = counts.has(arrow.to + LINK + arrow.from) ? 'mutual' : picked === arrow.from ? 'out' : picked === arrow.to ? 'into' : 'beside';
    return { kind: kind + weight, ink: INK[kind] };
  };
}

function Aim({ laid, id }: { laid: Laid; id: string | null }) {
  const flow = useReactFlow();
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const aimed = useRef('');
  useEffect(() => {
    const box = laid.boxes.find((b) => b.id === id || b.lines[0] === id);
    if (!id || !box || !width || aimed.current === `${id} ${laid.width} ${laid.height}`) return;
    aimed.current = `${id} ${laid.width} ${laid.height}`;
    const zoom = Math.max(flow.getZoom(), READABLE);
    const centre = { x: box.x + Math.min(box.width / 2, AIM_IN.x), y: box.y + Math.min(box.height / 2, AIM_IN.y) };
    void flow.setViewport({ x: width / 2 - centre.x * zoom, y: height / 2 - centre.y * zoom, zoom }, { duration: AIM_MS });
  }, [flow, laid, id, width, height]);
  return null;
}

export function ProjectCanvas({ graph, view, onView }: { graph: ProjectGraph; view: MapView; onView: (next: MapView) => void }) {
  const t = useT();
  const [full, setFull] = useState(false);
  const index = useMemo(() => indexOf(graph), [graph]);
  const shape = useMemo(() => ({ graph, index, opened: view.opened }), [graph, index, view.opened]);
  const built = useLaid(shape);
  const nodes = useMemo(() => {
    const acts: Acts = {
      open: (id) => onView({ opened: flipped(view.opened, id), picked: null, aim: view.opened.has(id) ? AREA + id : id }),
      ask: (id, title) => { setFull(false); pointAt({ kind: 'code', id: `:${id}`, title }); },
    };
    return built ? nodesOf(shape, built.laid, t, acts) : null;
  }, [t, shape, built, view.opened, onView]);
  const drawn = useMemo(() => (nodes && built ? { nodes: dimmed(nodes, built.laid, view.picked), edges: edgesOf(built.laid, view.picked, drawingOf(built.counts, view.picked)) } : null), [nodes, built, view.picked]);
  const bounds = useMemo(() => (built ? boundsOf(built.laid, null) : null), [built]);
  const pick = (id: string | null) => onView({ ...view, picked: id, aim: null });
  return (
    <CodeCanvas
      drawn={drawn} nodeTypes={nodeTypes} shownAs={detailOf(index, view.opened)} picked={view.picked} onPick={pick} full={full} onFull={setFull} minimap
      legend={<><span className="cc-line mutual">{t.review.lineMutual}</span><span className="cc-line out">{t.review.lineOut}</span><span className="cc-line into">{t.review.lineInto}</span><span className="cc-line thick">{t.review.lineThick}</span></>}
      tools={(
        <SegmentedControl label={t.review.detail} size="sm" value={detailOf(index, view.opened)} onChange={(value) => { if (isDetail(value)) onView({ opened: openedAt(graph, value), picked: null, aim: null }); }}>
          <SegmentedControlItem value={DETAIL.areas} label={t.review.detailAreas} />
          <SegmentedControlItem value={DETAIL.files} label={t.review.detailFiles} />
          <SegmentedControlItem value={DETAIL.all} label={t.review.detailAll} />
        </SegmentedControl>
      )}
    >
      {bounds && <Opening bounds={bounds} smallest={WHOLE_FROM} />}
      {built && <Aim laid={built.laid} id={view.aim} />}
    </CodeCanvas>
  );
}
