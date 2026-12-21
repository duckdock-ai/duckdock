import { useEffect, useMemo, useState } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { CHANGE, type ChangeMap, type ChangedUnit } from '../../../server/src/models/codeGraph.shared';
import type { Statechart } from '../../../server/src/shapes/statechart.shared';
import { useT, type Dict } from '../platform/i18n';
import { pointAt } from '../platform/point';
import { FLOW, layOut, type Laid } from './chartLayout';
import { boundsOf, CARD, CodeCanvas, dimmed, edgesOf, flipped, Frame, Opening, placing, READABLE, sizeOf, TONE, toneOf, UnitCard, type FrameNode, type Tone, type UnitNode, type UnitWords } from './codeCards';

const FOLD_LINES = 8;
const FOLD_FROM = 24;
const MINIMAP_FROM = 12;
const FOLDED = 'file:';

const touched = (unit: ChangedUnit) => toneOf(unit) !== TONE.same;
const listed = (units: ChangedUnit[]) => { const own = units.filter(touched); return own.length ? own : units; };
const foldSize = (units: ChangedUnit[]) => ({ width: CARD.narrow, height: CARD.head + Math.min(listed(units).length, FOLD_LINES + 1) * CARD.line + CARD.foot });

interface Acts { toggle: (id: string) => void; fold: (file: string) => void; ask: (unit: ChangedUnit) => void }
interface Words extends UnitWords { fold: string; unfold: string; about: (added: number, changed: number, near: number) => string; rest: (n: number) => string }
type FoldNode = Node<{ units: ChangedUnit[]; words: Words }, 'fold'>;
type Drawn = UnitNode | FoldNode | FrameNode;

function FoldCard({ data }: NodeProps<FoldNode>) {
  const { units, words } = data;
  const names = listed(units);
  const count = (tone: Tone) => units.filter((unit) => toneOf(unit) === tone).length;
  return (
    <div className="cc-unit cc-fold">
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <header><span className="cc-about">{words.about(count(TONE.added) + count(TONE.extra), count(TONE.changed), count(TONE.same))}</span></header>
      <pre>
        {names.slice(0, FOLD_LINES).map((unit) => <span key={unit.id} className={`cc-key-line ${toneOf(unit)}`}>{unit.name || words.top}</span>)}
        {names.length > FOLD_LINES && <span>{words.rest(names.length - FOLD_LINES)}</span>}
      </pre>
      <Handle type="source" position={Position.Right} isConnectable={false} />
    </div>
  );
}
const nodeTypes = { unit: UnitCard, fold: FoldCard, frame: Frame };

function chartOf(map: ChangeMap, folded: Set<string>): Statechart {
  const fileOf = new Map(map.units.map((unit) => [unit.id, unit.file]));
  const drawnId = (id: string) => { const file = fileOf.get(id) ?? ''; return folded.has(file) ? FOLDED + file : id; };
  const files = [...new Set(map.units.map((unit) => unit.file))].sort();
  const steps = new Map<string, { file: string; from: string; to: string }>();
  for (const use of map.uses) {
    const from = drawnId(use.from);
    const to = drawnId(use.to);
    if (from !== to) steps.set(`${from}→${to}`, { file: fileOf.get(use.from) ?? '', from, to });
  }
  return {
    title: '', phases: {}, bugs: [], distinct: map.units.length, whole: true,
    regions: files.map((file) => ({
      name: file,
      states: (folded.has(file) ? [FOLDED + file] : map.units.filter((unit) => unit.file === file).map((unit) => unit.id)).map((id) => ({ id, path: [id], phase: '', start: false, marks: [] })),
      steps: [...steps.values()].filter((step) => step.file === file).map(({ from, to }) => ({ from, to, label: '' })),
    })),
  };
}

interface Shape { map: ChangeMap; open: Set<string>; folded: Set<string> }
function useLaid(shape: Shape): Laid | null {
  const [got, setGot] = useState<{ of: Shape; laid: Laid } | null>(null);
  useEffect(() => {
    let current = true;
    const { map, open, folded } = shape;
    const sized = new Map(map.units.map((unit) => [unit.id, sizeOf(unit, open.has(unit.id))]));
    for (const file of folded) sized.set(FOLDED + file, foldSize(map.units.filter((unit) => unit.file === file)));
    void layOut(chartOf(map, folded), getComputedStyle(document.body).fontFamily, FLOW.right, sized).then((laid) => { if (current) setGot({ of: shape, laid }); });
    return () => { current = false; };
  }, [shape]);
  return got?.of === shape ? got.laid : null;
}

function nodesOf(shape: Shape, laid: Laid, words: Words, acts: Acts): Drawn[] {
  const units = new Map(shape.map.units.map((unit) => [unit.id, unit]));
  const nodes: Drawn[] = [];
  for (const { box, frame, at } of placing(laid)) {
    const file = box.lines[0] ?? '';
    const unit = units.get(box.id);
    if (frame) nodes.push({ ...at, type: 'frame', selectable: false, data: { label: file, folded: shape.folded.has(file), fold: words.fold, unfold: words.unfold, onFold: () => acts.fold(file) } });
    else if (unit) nodes.push({ ...at, type: 'unit', data: { unit, open: shape.open.has(unit.id), words, onToggle: acts.toggle, onAsk: acts.ask } });
    else if (box.id.startsWith(FOLDED)) nodes.push({ ...at, type: 'fold', data: { units: shape.map.units.filter((u) => FOLDED + u.file === box.id), words } });
  }
  return nodes;
}

const LEGEND: Tone[] = [TONE.added, TONE.changed, TONE.removed, TONE.waiting, TONE.extra];
const FLOW_KIND = { added: 'added', changed: 'changed', removed: 'removed', waiting: 'waiting', extra: 'extra', into: 'into', beside: 'beside' } as const;
type FlowKind = (typeof FLOW_KIND)[keyof typeof FLOW_KIND];
const FLOW_INK: Record<FlowKind, string> = { added: 'var(--color-text-teal)', changed: 'var(--color-text-yellow)', removed: 'var(--color-text-error)', waiting: 'var(--color-text-purple)', extra: 'var(--color-text-orange)', into: 'var(--color-text-blue)', beside: 'var(--color-border-emphasized)' };

function tonesOf(nodes: Drawn[]): Map<string, Tone> {
  const strongest = (units: ChangedUnit[]) => { const had = new Set(units.map(toneOf)); return LEGEND.find((tone) => had.has(tone)) ?? TONE.same; };
  return new Map(nodes.flatMap((node): [string, Tone][] => (node.type === 'unit' ? [[node.id, toneOf(node.data.unit)]] : node.type === 'fold' ? [[node.id, strongest(node.data.units)]] : [])));
}
function flowOf(tones: Map<string, Tone>, from: string, to: string): FlowKind {
  const source = tones.get(from) ?? TONE.same;
  if (source !== TONE.same) return source;
  const target = tones.get(to) ?? TONE.same;
  if (target === TONE.removed) return FLOW_KIND.removed;
  return target === TONE.same ? FLOW_KIND.beside : FLOW_KIND.into;
}
function lit(nodes: Drawn[], laid: Laid, picked: string | null) {
  const tones = tonesOf(nodes);
  return { nodes: dimmed(nodes, laid, picked), edges: edgesOf(laid, picked, (arrow) => { const kind = flowOf(tones, arrow.from, arrow.to); return { kind, ink: FLOW_INK[kind] }; }) };
}

const wordsOf = (t: Dict): Words => ({ more: t.review.codeMore, less: t.review.codeLess, why: t.review.planWhy, ask: t.review.askAgent, fold: t.review.foldFile, unfold: t.review.openFile, about: t.review.foldAbout, rest: t.review.foldRest, top: t.review.topLevel, proof: t.review.proof });
const filesOf = (map: ChangeMap) => new Set(map.units.map((unit) => unit.file));

export function ChangeCanvas({ map, taskId }: { map: ChangeMap; taskId: string }) {
  const t = useT();
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const [folded, setFolded] = useState<Set<string>>(() => (map.units.length > FOLD_FROM ? filesOf(map) : new Set()));
  const [full, setFull] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const shape = useMemo(() => ({ map, open, folded }), [map, open, folded]);
  const laid = useLaid(shape);
  const nodes = useMemo(() => {
    const acts: Acts = {
      toggle: (id) => setOpen((was) => flipped(was, id)),
      fold: (file) => { setPicked(null); setFolded((was) => flipped(was, file)); },
      ask: (unit) => { setFull(false); pointAt({ kind: 'code', id: `${taskId}:${unit.id}`, title: unit.name || t.review.topLevel }); },
    };
    return laid ? nodesOf(shape, laid, wordsOf(t), acts) : null;
  }, [t, shape, laid, taskId]);
  const drawn = useMemo(() => (nodes && laid ? lit(nodes, laid, picked) : null), [nodes, laid, picked]);
  const names: Record<Tone, string> = { added: t.review.changeAdded, changed: t.review.changeChanged, removed: t.review.changeRemoved, waiting: t.review.planWaiting, extra: t.review.planExtra, same: '' };
  const bounds = useMemo(() => (laid ? boundsOf(laid, new Set(map.units.filter(touched).map((unit) => (folded.has(unit.file) ? FOLDED + unit.file : unit.id)))) : null), [laid, map, folded]);
  const inLegend = (tone: Tone) => tone === TONE.added || tone === TONE.changed || (tone === TONE.removed ? map.units.some((unit) => unit.change === CHANGE.removed) : map.plan > 0);
  const allFolded = folded.size > 0;
  return (
    <CodeCanvas
      drawn={drawn} nodeTypes={nodeTypes} shownAs={`${folded.size}`} picked={picked} onPick={setPicked} full={full} onFull={setFull} minimap={map.units.length >= MINIMAP_FROM}
      legend={<>{LEGEND.filter(inLegend).map((tone) => <span key={tone} className={`cc-key ${tone}`}>{names[tone]}</span>)}<span className="cc-line own">{t.review.flowOut}</span><span className="cc-line into">{t.review.flowInto}</span></>}
      tools={() => <button type="button" className="cc-tool" onClick={() => { setPicked(null); setFolded(allFolded ? new Set() : filesOf(map)); }}>{allFolded ? t.review.openAll : t.review.foldAll}</button>}
    >
      {bounds && <Opening bounds={bounds} smallest={READABLE} />}
    </CodeCanvas>
  );
}
