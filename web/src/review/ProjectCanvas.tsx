import { useEffect, useMemo, useRef, useState } from 'react';
import { Handle, Position, useReactFlow, useViewport, useViewportStore, type Node, type NodeProps } from '@xyflow/react';
import { areaOf } from '../../../server/src/models/codeMap.shared';
import { CHANGE, FINDING, PLANNED, type ChangedUnit, type CodeUnit, type ProjectGraph } from '../../../server/src/models/codeGraph.shared';
import { NavIcon } from '../platform/icons';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { useT, type Dict } from '../platform/i18n';
import { pointAt } from '../platform/point';
import { BOX, measurer, STATE_FONT, type Arrow, type Box, type Laid, type Size } from './chartLayout';
import { layOutMap, type AreaCache, type Link, type MapArea, type MapInput } from './mapLayout';
import { boundsOf, CARD, CodeCanvas, dimmed, edgesOf, type RoutedEdge, flipped, Frame, Opening, placing, READABLE, sizeOf, UnitCard, type Drawing, type FrameNode, type UnitNode, type UnitWords } from './codeCards';
import { TourBar, CardActs, cardBeside, CARD_ROOM, ChangedToggle, GroupChips, LensNote, MapKeysHelp, MapSearch, PickedCard, pickedFree, type LensItem } from './mapTools';
import { clearOf, TEST_AREA, type Viewport } from './mapOpening';
import { hasMarks, mapActOf, type MapAct } from './mapKeys';
import { hereOf, LENS, titleOfDrawn, useLens, type Lens, type LensActs } from './mapLens';
import { DIAGRAM, areaTitle, groupTitle, pileTitle, useMapSearch, usePickedCard, type AreaWords, type DiagramKind, type MapFound, type MapHit, type Picked } from './projectMap';

export const AREA = 'area:';
export const FILE = 'file:';
export interface MapView { opened: Set<string>; picked: string | null; aim: string | null }
export const CLOSED: MapView = { opened: new Set(), picked: null, aim: null };
export const DETAIL = { areas: 'areas', files: 'files', all: 'all' } as const;
const TOUR_ITEM = 'tour';
export interface TourOn { n: number; total: number; title: string; areas: string[]; onStep: (by: number) => void; onExit: () => void }
type Detail = (typeof DETAIL)[keyof typeof DETAIL];
const isDetail = (value: string): value is Detail => Object.values<string>(DETAIL).includes(value);
function MapDetail({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const t = useT();
  const items = [{ value: DETAIL.areas, label: t.review.detailAreas }, { value: DETAIL.files, label: t.review.detailFiles }, { value: DETAIL.all, label: t.review.detailAll }, { value: TOUR_ITEM, label: t.review.detailTour }];
  return (
    <>
      <span className="map-detail wide"><SegmentedControl label={t.review.detail} size="sm" value={value} onChange={onChange}>{items.map((item) => <SegmentedControlItem key={item.value} value={item.value} label={item.label} />)}</SegmentedControl></span>
      <span className="map-detail compact"><Selector label={t.review.detail} isLabelHidden size="sm" width="100%" placeholder={t.review.detail} options={items} value={value || undefined} onChange={(next) => { if (next) onChange(next); }} /></span>
    </>
  );
}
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
const FIT = { padding: 0.2, min: 0.45, max: 1, whole: 0.15 };
const ABOVE_CARD = 0.28;
const UNDER_NOTE = 0.62;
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

function areaPart(area: AreaInfo, shape: Shape, links: Link[]): MapArea {
  const { index, opened } = shape;
  const files = [...area.files].sort();
  const base = { id: AREA + area.id, label: areaTitle(area.id, shape.words), links };
  if (!opened.has(area.id)) return { ...base, closed: PILE, leaves: [], inners: [] };
  return {
    ...base, closed: null,
    leaves: files.filter((file) => !opened.has(file)).map((file) => ({ id: FILE + file, size: PILE })),
    inners: files.filter((file) => opened.has(file)).map((file) => ({ id: FILE + file, label: file, leaves: (index.files.get(file) ?? []).map((unit) => ({ id: unit.id, size: sizeOf(asChanged(unit), false) })) })),
  };
}

interface Shape { graph: ProjectGraph; index: Index; opened: Set<string>; words: AreaWords }
interface Built { laid: Laid; counts: Map<string, number> }
function mapOf(shape: Shape): { input: MapInput; counts: Map<string, number> } {
  const { graph, index, opened } = shape;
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
    label: groupTitle(group, shape.words),
    areas: [...index.areas.values()].filter((area) => area.group === group).map((area) => areaPart(area, shape, inside.get(area.id) ?? [])),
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

type PileNode = Node<{ title: string; about: string; warn: string; found: string; open: string; ask: string; onOpen: () => void; onAsk: () => void }, 'pile'>;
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
      {data.found && <div className="cc-why cc-found">{data.found}</div>}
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
  const pile = (id: string, title: string, about: string, warn: string) => ({ type: 'pile' as const, data: { title, about, warn, found: '', open: t.review.openBox, ask: t.review.askAgent, onOpen: () => acts.open(id), onAsk: () => acts.ask(id, title) } });
  for (const { box, frame, at } of placing(laid)) {
    const name = box.lines[0] ?? '';
    const unit = units.get(box.id);
    const area = index.areas.get(box.id.slice(AREA.length));
    const file = box.id.slice(FILE.length);
    if (frame) nodes.push({ ...at, type: 'frame', selectable: false, data: { label: name, folded: false, fold: t.review.foldBox, unfold: t.review.openBox, onFold: box.kind === BOX.parent ? () => acts.open(box.id.startsWith(AREA) ? box.id.slice(AREA.length) : file) : null } });
    else if (unit) nodes.push({ ...at, type: 'unit', data: { unit: asChanged(unit), open: false, words, onToggle: () => undefined, onAsk: (u) => acts.ask(u.id, u.name || t.review.topLevel) } });
    else if (box.id.startsWith(AREA) && area) nodes.push({ ...at, ...pile(area.id, pileTitle(area.name, shape.words), t.review.areaAbout(area.files.size, area.units), index.loops.has(area.id) ? t.review.areaLoops(index.loops.get(area.id) ?? 0) : '') });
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

interface AimRoom { width: number; height: number; underNote: boolean }
function aimedAt(box: Box, zoomNow: number, { width, height, underNote }: AimRoom): Viewport {
  const zoom = Math.max(zoomNow, READABLE);
  const centre = { x: box.x + Math.min(box.width / 2, AIM_IN.x), y: box.y + Math.min(box.height / 2, AIM_IN.y) };
  const beside = cardBeside(width, Math.min(box.width, AIM_IN.x * 2) * zoom);
  const at = underNote ? { x: width / 2, y: height * UNDER_NOTE } : beside ? { x: (width - CARD_ROOM) / 2, y: height / 2 } : { x: width / 2, y: height * ABOVE_CARD };
  return { x: at.x - centre.x * zoom, y: at.y - centre.y * zoom, zoom };
}
function Aim({ laid, id, underNote }: { laid: Laid; id: string | null; underNote: boolean }) {
  const flow = useReactFlow();
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const aimed = useRef('');
  useEffect(() => {
    const box = laid.boxes.find((b) => b.id === id || b.lines[0] === id);
    if (!id || !box || !width || aimed.current === `${id} ${laid.width} ${laid.height}`) return;
    aimed.current = `${id} ${laid.width} ${laid.height}`;
    void flow.setViewport(aimedAt(box, flow.getZoom(), { width, height, underNote }), { duration: AIM_MS });
  }, [flow, laid, id, width, height, underNote]);
  return null;
}
function PickedClear({ laid, id }: { laid: Laid; id: string | null }) {
  const flow = useReactFlow();
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (seen.current === id) return;
    seen.current = id;
    const box = laid.boxes.find((b) => b.id === id);
    if (!box || !width || clearOf(box, flow.getViewport(), pickedFree(width, height))) return;
    void flow.setViewport(aimedAt(box, flow.getZoom(), { width, height, underNote: false }), { duration: AIM_MS });
  }, [flow, laid, id, width, height]);
  return null;
}

function drawnOf(id: string, index: Index, opened: Set<string>): string | null {
  if (index.areaOfUnit.has(id)) return drawnId(id, index, opened);
  if (!id.startsWith(FILE)) return null;
  const file = id.slice(FILE.length);
  const area = areaOf(file).id;
  return index.areas.has(area) ? (opened.has(area) ? FILE + file : AREA + area) : null;
}
function countsOf(ids: string[] | null, index: Index, opened: Set<string>): Map<string, number> | null {
  if (!ids) return null;
  const counts = new Map<string, number>();
  for (const one of ids) { const id = drawnOf(one, index, opened); if (id) counts.set(id, (counts.get(id) ?? 0) + 1); }
  return counts;
}
function marked(nodes: Drawn[], keep: (id: string) => boolean, found: Map<string, number> | null, here: (count: number) => string, anchors: Set<string>): Drawn[] {
  return nodes.map((node) => {
    if (node.type === 'frame') return node;
    const count = found?.get(node.id) ?? 0;
    const withCount = node.type === 'pile' && count ? { ...node, data: { ...node.data, found: here(count) } } : node;
    return keep(node.id) ? { ...withCount, className: count || anchors.has(node.id) ? 'found' : withCount.className ?? '' } : { ...withCount, className: 'dim' };
  });
}
function pickedOf(id: string | null): Picked | null {
  if (!id) return null;
  if (id.startsWith(AREA)) return { kind: 'area', area: id.slice(AREA.length) };
  return { kind: 'node', node: id.startsWith(FILE) ? id.slice(FILE.length) : id };
}
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

function useMapKeys(within: React.RefObject<HTMLDivElement | null>, act: (act: MapAct) => boolean): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const inside = e.target instanceof Node && !!within.current?.contains(e.target);
      const what = mapActOf({ key: e.key, taken: e.defaultPrevented, withModifier: e.metaKey || e.ctrlKey || e.altKey, typing: typing(e.target), inside });
      if (what && act(what)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [within, act]);
}

const UNZOOM = '--map-unzoom';
function RingScale({ within }: { within: React.RefObject<HTMLDivElement | null> }) {
  const { zoom } = useViewport();
  useEffect(() => { within.current?.style.setProperty(UNZOOM, String(1 / Math.max(zoom, FIT.whole))); }, [within, zoom]);
  return null;
}

function FitTo({ ids, laid }: { ids: string[]; laid: Laid }) {
  const flow = useReactFlow();
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const fitted = useRef('');
  useEffect(() => {
    const key = `${ids.join(' ')} ${laid.width} ${laid.height}`;
    if (!ids.length || !width || fitted.current === key) return;
    fitted.current = key;
    const all = boundsOf(laid, new Set(ids));
    const fits = Math.min(width / Math.max(all.width, 1), height / Math.max(all.height, 1)) * (1 - FIT.padding) >= FIT.min;
    const chosen = fits ? ids : ids.slice(0, 1);
    void flow.fitView({ nodes: chosen.map((id) => ({ id })), padding: FIT.padding, minZoom: FIT.min, maxZoom: FIT.max, duration: AIM_MS });
  }, [flow, ids, laid, width, height]);
  return null;
}

function keptEdges(edges: RoutedEdge[], keep: (id: string) => boolean, onPath: Set<string>): RoutedEdge[] {
  return edges.map((edge) => {
    if (onPath.has(`${edge.source} ${edge.target}`) || onPath.has(`${edge.target} ${edge.source}`)) return { ...edge, className: `${edge.className ?? ''} on-path`, zIndex: 2 };
    return keep(edge.source) && keep(edge.target) ? edge : { ...edge, className: `${edge.className ?? ''} dim`, animated: false };
  });
}

const LIST_SHOWN = 5;
const ONE_BY_ONE = 6;
function pathPairs(lens: Lens | null, index: Index, opened: Set<string>): Set<string> {
  if (lens?.kind !== LENS.path) return new Set();
  const drawnHops = lens.ids.flatMap((id) => drawnOf(id, index, opened) ?? []).filter((id, at, all) => id !== all[at - 1]);
  return new Set(drawnHops.slice(1).map((id, at) => `${drawnHops[at] ?? ''} ${id}`));
}
function lensItems(lens: Lens | null, index: Index, words: AreaWords, here: (count: number) => string): LensItem[] {
  if (!lens || lens.kind === LENS.pick) return [];
  if (lens.kind === LENS.path || lens.ids.length <= ONE_BY_ONE) return lens.ids.map((id) => ({ key: id, label: titleOfDrawn(id, words), go: id }));
  const byArea = new Map<string, { count: number; first: string }>();
  for (const id of lens.ids) {
    const area = index.areaOfUnit.get(id) ?? (id.startsWith(FILE) ? areaOf(id.slice(FILE.length)).id : '');
    const known = byArea.get(area);
    if (known) known.count += 1; else if (area) byArea.set(area, { count: 1, first: id });
  }
  const testFirst = (area: string) => Number(TEST_AREA.test(area));
  return [...byArea].sort(([a, x], [b, y]) => testFirst(a) - testFirst(b) || y.count - x.count).slice(0, LIST_SHOWN).map(([area, { count, first }]) => ({ key: area, label: `${areaTitle(area, words)}: ${here(count)}`, go: first }));
}

interface ActContext { view: MapView; onView: (next: MapView) => void; graph: ProjectGraph; lens: LensActs; tour: TourOn | null; onTour: () => void; marked: boolean; clearSearch: () => void; focusFind: () => void }
function pickedAct(what: 'path' | 'impact', { view, onView, lens }: ActContext): void {
  if (!view.picked || (what === 'path' && view.picked.startsWith(AREA))) return;
  (what === 'path' ? lens.pathFrom : lens.impact)(view.picked);
  onView({ ...view, picked: null, aim: null });
}
function runAct(what: MapAct, at: ActContext): boolean {
  const { view, onView, graph, lens, tour } = at;
  if (what === 'clear' && !at.marked) return false;
  if (what === 'find') at.focusFind();
  else if (what === 'clear') { at.clearSearch(); lens.clear(); onView({ ...view, picked: null }); }
  else if (what === 'tour') { if (tour) tour.onExit(); else at.onTour(); }
  else if (what === 'next' || what === 'prev') tour?.onStep(what === 'next' ? 1 : -1);
  else if (what === 'changed') { lens.changed(); onView({ ...view, aim: null }); }
  else if (what === 'path' || what === 'impact') pickedAct(what, at);
  else onView({ opened: openedAt(graph, what === 'areas' ? DETAIL.areas : what === 'files' ? DETAIL.files : DETAIL.all), picked: null, aim: null });
  return true;
}

function anchorsOf(lens: Lens | null, tour: TourOn | null, index: Index, opened: Set<string>): Set<string> {
  const lensAnchors = (lens?.anchors ?? []).flatMap((id) => drawnOf(id, index, opened) ?? (id.startsWith(AREA) ? [id] : []));
  const tourAnchors = (tour?.areas ?? []).filter((area) => !opened.has(area)).map((area) => AREA + area);
  return new Set([...lensAnchors, ...tourAnchors]);
}
function fitOrder(found: Map<string, number> | null, anchors: Set<string>, lensOn: boolean, aim: string | null): string[] {
  if ((!found?.size && !anchors.size) || aim) return [];
  const hits = [...(found?.keys() ?? [])];
  return [...new Set(lensOn ? [...anchors, ...hits] : [...hits, ...anchors])];
}
const kindOf = (lens: Lens | null) => lens?.kind ?? null;
const hitsOf = (searched: MapFound | null) => searched?.hits ?? null;
interface MarkedDrawing { nodes: Drawn[] | null; built: Built | null; picked: string | null; keep: ((id: string) => boolean) | null; found: Map<string, number> | null; anchors: Set<string>; here: (count: number) => string; pairs: Set<string> }
function drawingWith({ nodes, built, picked, keep, found, anchors, here, pairs }: MarkedDrawing) {
  if (!nodes || !built) return null;
  const plain = dimmed(nodes, built.laid, picked);
  const edges = edgesOf(built.laid, picked, drawingOf(built.counts, picked));
  return keep ? { nodes: marked(plain, keep, found, here, anchors), edges: keptEdges(edges, keep, pairs) } : { nodes: plain, edges };
}
function useMarks(lens: Lens | null, tour: TourOn | null, hits: MapHit[] | null, index: Index, opened: Set<string>) {
  const lensOn = !!lens && lens.kind !== LENS.pick;
  const lensIds = useMemo(() => (lensOn ? lens?.ids ?? [] : null), [lensOn, lens]);
  const anchors = useMemo(() => anchorsOf(lens, tour, index, opened), [lens, tour, index, opened]);
  const found = useMemo(() => countsOf(lensIds ?? hits?.map((hit) => hit.id) ?? null, index, opened), [lensIds, hits, index, opened]);
  return { lensOn, lensIds, anchors, touring: !!tour?.areas.length, found };
}

function drawPicked(picked: string | null, onDraw: (kind: DiagramKind, target: string) => void): void {
  if (!picked || picked.startsWith(FILE)) return;
  if (picked.startsWith(AREA)) onDraw(DIAGRAM.area, picked.slice(AREA.length));
  else onDraw(DIAGRAM.flow, picked);
}

interface CanvasProps { projectId: string; projectName: string; graph: ProjectGraph; view: MapView; onView: (next: MapView) => void; tour: TourOn | null; onTour: () => void; onDraw: (kind: DiagramKind, target: string) => void }
export function ProjectCanvas({ projectId, projectName, graph, view, onView, tour, onTour, onDraw }: CanvasProps) {
  const t = useT();
  const [full, setFull] = useState(false);
  const index = useMemo(() => indexOf(graph), [graph]);
  const words = useMemo<AreaWords>(() => ({ project: projectName, rootFiles: t.review.rootFiles }), [projectName, t]);
  const shape = useMemo(() => ({ graph, index, opened: view.opened, words }), [graph, index, view.opened, words]);
  const built = useLaid(shape);
  const nodes = useMemo(() => {
    const acts: Acts = {
      open: (id) => onView({ opened: flipped(view.opened, id), picked: null, aim: (index.areas.has(id) ? AREA : FILE) + id }),
      ask: (id, title) => { setFull(false); pointAt({ kind: 'code', id: `:${id}`, title }); },
    };
    return built ? nodesOf(shape, built.laid, t, acts) : null;
  }, [t, shape, built, view.opened, onView, index]);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const searched = useMapSearch(projectId, query);
  const hits = hitsOf(searched);
  const lens = useLens(projectId, words);
  const { lensOn, anchors, touring, found } = useMarks(lens.lens, tour, hits, index, view.opened);
  const groups = useMemo(() => [...new Set([...index.areas.values()].map((area) => area.group))].sort(), [index]);
  const keep = useMemo(() => {
    if (!group && !found?.size && !lensOn && !touring) return null;
    const inGroup = (id: string) => !group || index.areas.get(areaOfDrawn(id, index))?.group === group;
    return (id: string) => inGroup(id) && (anchors.has(id) || (!found?.size && !lensOn && !touring) || !!found?.has(id));
  }, [group, found, index, anchors, lensOn, touring]);
  const drawn = useMemo(() => drawingWith({ nodes, built, picked: view.picked, keep, found, anchors, here: hereOf(lensOn ? kindOf(lens.lens) : null, t), pairs: pathPairs(lens.lens, index, view.opened) }), [nodes, built, view.picked, found, keep, t, lensOn, lens.lens, anchors, index, view.opened]);
  const fitIds = useMemo(() => fitOrder(found, anchors, lensOn, view.aim), [found, anchors, view.aim, lensOn]);
  const items = useMemo(() => lensItems(lens.lens, index, words, hereOf(kindOf(lens.lens), t)), [lens.lens, index, words, t]);
  const card = usePickedCard(projectId, pickedOf(view.picked));
  const within = useRef<HTMLDivElement>(null);
  const pick = (id: string | null) => { if (id && lens.lens?.kind === LENS.pick) lens.pathTo(id); else onView({ ...view, picked: id, aim: null }); };
  const first = () => { const id = hits?.map((hit) => drawnOf(hit.id, index, view.opened)).find(Boolean); if (id) onView({ ...view, picked: id, aim: id }); };
  const goTo = (id: string) => {
    const file = index.fileOfUnit.get(id) ?? (id.startsWith(FILE) ? id.slice(FILE.length) : '');
    const area = index.areaOfUnit.get(id) ?? (file ? areaOf(file).id : '');
    const deep = lens.lens?.kind === LENS.path;
    const opened = deep ? new Set([...view.opened, area, ...(index.areaOfUnit.has(id) ? [file] : [])]) : view.opened;
    onView({ opened, picked: null, aim: drawnOf(id, index, opened) ?? AREA + area });
  };
  const show = (id: string) => { const file = index.fileOfUnit.get(id); if (file) onView({ opened: new Set([...view.opened, areaOf(file).id, file]), picked: id, aim: id }); };
  const finds = { inline: useRef<HTMLInputElement>(null), full: useRef<HTMLInputElement>(null) };
  const marked = hasMarks({ query, group, lens: !!lens.lens, picked: view.picked });
  const act = (what: MapAct) => runAct(what, { view, onView, graph, lens, tour, onTour, marked, clearSearch: () => { setQuery(''); setGroup(null); }, focusFind: () => (full ? finds.full : finds.inline).current?.focus() });
  useMapKeys(within, act);
  return (
    <div ref={within} className="map-canvas" tabIndex={-1}>
      <CodeCanvas
        drawn={drawn} nodeTypes={nodeTypes} shownAs={detailOf(index, view.opened)} picked={view.picked} onPick={pick} full={full} onFull={setFull} minimap toolsInBar
        legend={<span className="map-legend"><ChangedToggle diff={lens.diff} on={lens.lens?.kind === LENS.changed} onToggle={lens.changed} /><GroupChips groups={groups} focus={group} onFocus={setGroup} words={words} /></span>}
        tools={(surfaceFull) => (
          <>
            <MapSearch query={query} found={hits ? hits.length : null} capped={(searched?.more ?? 0) > 0} onQuery={(next) => { setQuery(next); if (view.aim) onView({ ...view, aim: null }); }} onFirst={first} inputRef={surfaceFull ? finds.full : finds.inline} />
            <MapDetail value={tour ? TOUR_ITEM : detailOf(index, view.opened)} onChange={(value) => { if (value === TOUR_ITEM) { onTour(); return; } tour?.onExit(); if (isDetail(value)) onView({ opened: openedAt(graph, value), picked: null, aim: null }); }} />
            <button type="button" className="map-keys" aria-label={t.review.mapKeysTitle} title={t.review.mapKeysTitle} aria-pressed={help} onClick={() => setHelp((was) => !was)}>?</button>
          </>
        )}
      >
        {built && <Opening laid={built.laid} ids={null} whole={WHOLE_FROM} />}
        {built && <Aim laid={built.laid} id={tour?.areas[0] && !view.opened.has(tour.areas[0]) ? AREA + tour.areas[0] : view.aim} underNote={!!lens.lens && !view.picked} />}
        <RingScale within={within} />
        {built && <FitTo ids={fitIds} laid={built.laid} />}
        {built && <PickedClear laid={built.laid} id={view.aim || lens.lens ? null : view.picked} />}
        {view.picked && <PickedCard card={card} words={words} onShow={show} onClose={() => onView({ ...view, picked: null, aim: null })} acts={<CardActs isArea={view.picked.startsWith(AREA)} isDeclaration={index.areaOfUnit.has(view.picked)} onDraw={() => drawPicked(view.picked, onDraw)} onPath={() => act('path')} onImpact={() => act('impact')} />} />}
        {tour && !lens.lens && tour.total > 0 && <TourBar n={tour.n} total={tour.total} title={areaTitle(tour.title, words)} onStep={tour.onStep} onExit={tour.onExit} />}
        {lens.lens && <LensNote note={lens.lens.note} items={items} chain={lens.lens.kind === LENS.path} onGo={goTo} onClose={lens.clear} />}
        {help && <MapKeysHelp />}
      </CodeCanvas>
    </div>
  );
}
