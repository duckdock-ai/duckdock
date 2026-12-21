import { canvasOptions } from '../platform/canvas';
import { useDark } from '../platform/theme';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import { FullScreen } from '../platform/FullScreen';
import { More } from '../platform/More';
import { Background, ConnectionMode, Controls, MiniMap, Panel, ReactFlow, ReactFlowProvider, useNodesInitialized, useReactFlow, useViewportStore } from '@xyflow/react';
import { Button } from '@astryxdesign/core/Button';
import { ITEM_KINDS, PLAIN_SHAPE, type ItemKind, type Shape } from '../../../server/src/knowledge/diagram.shared';
import { useT } from '../platform/i18n';
import { boxOf, comboOf, cutOf, dropsOf, edgeId, edgesOf, freshId, groupAt, groupOps, linedUp, NO_GUIDES, nodesOf, pasteOps, removeOps, SELECT_KEY, SHORTCUTS, TOOL_KEYS, type Act, type Cut, type DiagramNode, type LinkEdge, type Tool } from './diagramDrawn';
import { BLOCK, sizeOf, type Point } from './diagramLayout';
import { savePicture } from './diagramPicture';
import { Sign, SIGNS } from './diagramShapes';
import { ContextMenu, GuideLines, KeysHelp, Legend, Palette, SelectionBar, type LegendAt, type MenuRow } from './diagramTools';
import { DiagramActs, edgeTypes, nodeTypes, type Acts } from './diagramViews';
import { NO_PLACES, useDiagram, type DiagramPage, type Drawn, type Edit } from './useDiagram';

export type { DiagramPage };

const GRID = 12;
const EDGE_ROOM = '24px' as const;
const PALETTE_ROOM = '72px' as const;
const FIT = { padding: { top: EDGE_ROOM, right: EDGE_ROOM, bottom: EDGE_ROOM, left: PALETTE_ROOM }, maxZoom: 1 };
const READABLE = 0.8;
const FIT_SHARE = 0.85;
const FRAME = 'frame';
const MIN_ZOOM = 0.1;
const CONNECT_REACH = 70;
const HALF = 2;
const PASTE_SHIFT: Point = { x: 24, y: 24 };
const NEXT_GAP = 80;
const MINIMAP_FROM = 16;
const clipboard: { cut: Cut | null } = { cut: null };

const again = <T extends { id: string }>(list: T[], ids: string[]): T[] => list.map((n) => ({ ...n, selected: ids.includes(n.id) }));
const chosenOf = (list: { id: string; selected?: boolean }[]) => list.filter((n) => n.selected).map((n) => n.id);

function useShown(drawn: Drawn, editable: boolean) {
  const derived = useMemo(() => nodesOf(drawn, editable), [drawn, editable]);
  const lines = useMemo(() => edgesOf(drawn, editable), [drawn, editable]);
  const [wanted, setWanted] = useState<string[] | null>(null);
  const [nodes, setNodes] = useState({ of: derived, list: derived });
  const [edges, setEdges] = useState({ of: lines, list: lines });
  if (nodes.of !== derived) {
    const ready = wanted?.every((id) => derived.some((n) => n.id === id)) ? wanted : null;
    setNodes({ of: derived, list: again(derived, ready ?? chosenOf(nodes.list)) });
    if (ready) setWanted(null);
  }
  if (edges.of !== lines) setEdges({ of: lines, list: again(lines, chosenOf(edges.list)) });
  return {
    nodes: nodes.list, edges: edges.list, chooseSoon: setWanted,
    choose: (items: string[], links: string[] = []) => { setNodes((s) => ({ ...s, list: again(s.list, items) })); setEdges((s) => ({ ...s, list: again(s.list, links) })); },
    changeNodes: (work: (list: DiagramNode[]) => DiagramNode[]) => setNodes((s) => ({ ...s, list: work(s.list) })),
    changeEdges: (work: (list: LinkEdge[]) => LinkEdge[]) => setEdges((s) => ({ ...s, list: work(s.list) })),
  };
}

interface Hands {
  drawn: Drawn; edit: Edit; shown: ReturnType<typeof useShown>; surface: RefObject<HTMLDivElement | null>;
  setNaming: (id: string | null) => void; nameSoon: (id: string) => void; undo: (() => Promise<void>) | undefined; redo: (() => Promise<void>) | undefined; leave: () => void;
}
function useHands({ drawn, edit, shown, surface, setNaming, nameSoon, undo, redo, leave }: Hands) {
  const t = useT();
  const flow = useReactFlow();
  const { diagram } = drawn;
  const items = chosenOf(shown.nodes);
  const links = chosenOf(shown.edges);
  const centre = (): Point => { const box = surface.current?.getBoundingClientRect(); return flow.screenToFlowPosition({ x: (box?.left ?? 0) + (box?.width ?? 0) / HALF, y: (box?.top ?? 0) + (box?.height ?? 0) / HALF }); };
  const place = (kind: ItemKind, more: { at?: Point; from?: string; into?: string | undefined; shape?: Shape | undefined } = {}) => {
    const id = freshId(kind);
    const at = more.at ?? centre();
    const shape = more.shape && more.shape !== PLAIN_SHAPE ? more.shape : undefined;
    const size = sizeOf({ kind, shape });
    const group = 'into' in more ? more.into : groupAt(drawn, at);
    const made = { op: 'add' as const, kind, id, ...(kind === 'entry' ? {} : { title: shape === 'text' ? t.diagram.freshText : t.diagram.fresh[kind] }), ...(shape ? { shape } : {}), ...(group ? { group } : {}) };
    void edit([made, ...(more.from ? [{ op: 'link' as const, from: more.from, to: id }] : [])], { [id]: { x: at.x - size.w / HALF, y: at.y - size.h / HALF } });
    shown.chooseSoon([id]);
    if (kind !== 'entry') nameSoon(id);
  };
  const paste = (cut: Cut) => {
    if (!cut.items.length) return;
    const made = pasteOps(cut, diagram, PASTE_SHIFT);
    void edit(made.ops, made.places);
    shown.chooseSoon(made.ids);
  };
  const only = items.length === 1 ? diagram.items.find((i) => i.id === items[0]) : undefined;
  const ACTS: Record<Act, () => void> = {
    undo: () => void undo?.(),
    redo: () => void redo?.(),
    duplicate: () => paste(cutOf(drawn, items)),
    copy: () => { if (items.length) clipboard.cut = cutOf(drawn, items); },
    paste: () => { if (clipboard.cut) paste(clipboard.cut); },
    all: () => shown.choose(diagram.items.map((i) => i.id), diagram.links.map(edgeId)),
    group: () => { if (items.length < HALF) return; const made = groupOps(diagram, items, t.diagram.fresh.group); void edit(made.ops); shown.chooseSoon([made.id]); nameSoon(made.id); },
    rename: () => { if (only && only.kind !== 'entry') setNaming(only.id); else if (!items.length && links.length === 1 && links[0]) setNaming(links[0]); },
    next: () => { const box = only ? boxOf(drawn, only.id) : undefined; if (only && box) place('block', { at: { x: box.x + box.w + NEXT_GAP + BLOCK.w / HALF, y: box.y + box.h / HALF }, from: only.id, into: only.group }); },
    remove: () => { const ops = removeOps(items, diagram.links.filter((l) => links.includes(edgeId(l)))); if (ops.length) void edit(ops); },
    fit: () => void flow.fitView(FIT),
    leave,
  };
  const run = (act: Act) => { ACTS[act](); surface.current?.focus(); };
  return { items, links, place, run, pointOf: (e: { clientX: number; clientY: number }) => flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }) };
}

function useNaming(nodes: DiagramNode[]) {
  const [naming, setNaming] = useState<string | null>(null);
  const [whenDrawn, nameSoon] = useState<string | null>(null);
  if (whenDrawn && nodes.some((n) => n.id === whenDrawn && n.measured)) { setNaming(whenDrawn); nameSoon(null); }
  return { naming, setNaming, nameSoon };
}

function OpenReadable({ on, links }: { on: boolean; links: { from: string; to: string }[] }) {
  const flow = useReactFlow();
  const ready = useNodesInitialized();
  const width = useViewportStore((state) => state.width);
  const height = useViewportStore((state) => state.height);
  const opened = useRef(false);
  useEffect(() => {
    if (!on || !ready || !width || opened.current) return;
    opened.current = true;
    const all = flow.getNodesBounds(flow.getNodes());
    if (Math.min(width / Math.max(all.width, 1), height / Math.max(all.height, 1)) * FIT_SHARE >= READABLE) { void flow.fitView(FIT); return; }
    const degree = new Map<string, number>();
    for (const link of links) for (const end of [link.from, link.to]) degree.set(end, (degree.get(end) ?? 0) + 1);
    const items = flow.getNodes().filter((node) => node.type !== FRAME);
    const focus = [...items].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))[0];
    if (!focus) return;
    const near = links.flatMap((link) => (link.from === focus.id ? [link.to] : link.to === focus.id ? [link.from] : []));
    const shown = [focus];
    for (const node of items.filter((one) => near.includes(one.id)).sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))) {
      const box = flow.getNodesBounds([...shown, node]);
      if (Math.min(width / Math.max(box.width, 1), height / Math.max(box.height, 1)) * FIT_SHARE >= READABLE) shown.push(node);
    }
    void flow.fitView({ ...FIT, nodes: shown.map((node) => ({ id: node.id })), minZoom: READABLE });
  }, [on, ready, width, height, flow, links]);
  return null;
}

function useFits(layout: string) {
  const { fitView } = useReactFlow();
  const afterTidy = useRef(false);
  useEffect(() => {
    if (!afterTidy.current || layout !== NO_PLACES) return;
    afterTidy.current = false;
    void fitView(FIT);
  }, [layout, fitView]);
  return () => { afterTidy.current = true; };
}

interface View { asText: boolean; help: boolean; allTones: boolean; dragging: boolean }

interface Full { full: boolean; onFull: (full: boolean) => void }
interface CornerProps extends Full { editable: boolean; setView: (work: (v: View) => View) => void; onTidy: () => void; onSave: (as: 'svg' | 'png') => void }
function Corner({ editable, full, onFull, setView, onTidy, onSave }: CornerProps) {
  const t = useT();
  return (
    <Panel position="top-right" className="dg-corner">
      {editable && <Button size="sm" variant="ghost" label={t.diagram.legend} onClick={() => setView((v) => ({ ...v, allTones: !v.allTones }))} />}
      <More
        label={t.diagram.more} alignment="end"
        items={[
          ...(editable ? [{ label: t.diagram.tidy, onClick: onTidy }] : []),
          { label: t.diagram.asText, onClick: () => setView((v) => ({ ...v, asText: true })) },
          { label: t.diagram.saveSvg, onClick: () => onSave('svg') },
          { label: t.diagram.savePng, onClick: () => onSave('png') },
          { label: t.diagram.keysHelp, onClick: () => setView((v) => ({ ...v, help: !v.help })) },
        ]}
      />
      <button type="button" className="dg-sign" title={full ? t.diagram.small : t.diagram.full} aria-label={full ? t.diagram.small : t.diagram.full} aria-pressed={full} onClick={() => onFull(!full)}><Sign d={full ? SIGNS.small : SIGNS.full} /></button>
    </Panel>
  );
}

type Asked = { at: Point; on: 'pane' | 'item' | 'link'; point: Point } | null;
type Pointed = { clientX: number; clientY: number; preventDefault: () => void };
interface MenuNeeds { hands: ReturnType<typeof useHands>; surface: RefObject<HTMLDivElement | null>; setNaming: (id: string) => void; onTidy: () => void }
function useMenu({ hands, surface, setNaming, onTidy }: MenuNeeds): { asked: Asked; close: () => void; asking: (e: Pointed, on: NonNullable<Asked>['on']) => void; rows: MenuRow[] } {
  const t = useT();
  const [asked, ask] = useState<Asked>(null);
  const close = useCallback(() => ask(null), []);
  const { items, links, place, run, pointOf } = hands;
  const asking = (e: Pointed, on: NonNullable<Asked>['on']) => {
    e.preventDefault();
    const box = surface.current?.getBoundingClientRect();
    ask({ on, point: pointOf(e), at: { x: e.clientX - (box?.left ?? 0), y: e.clientY - (box?.top ?? 0) } });
  };
  const act = (name: Act): MenuRow => ({ label: t.diagram.keys[name], run: () => run(name) });
  const here: MenuRow[] = asked ? ITEM_KINDS.map((kind) => ({ label: t.diagram.here(t.diagram.add[kind]), run: () => place(kind, { at: asked.point }) })) : [];
  const rows: Record<NonNullable<Asked>['on'], MenuRow[]> = {
    pane: [...here, ...(clipboard.cut ? [act('paste')] : []), act('all'), { label: t.diagram.tidy, run: onTidy }],
    item: [...(items.length === 1 ? [act('rename')] : []), act('duplicate'), act('copy'), ...(items.length > 1 ? [act('group')] : []), act('remove')],
    link: [...(links[0] ? [{ label: t.diagram.link, run: () => setNaming(links[0] ?? '') }] : []), act('remove')],
  };
  return { asked, close, asking, rows: asked ? rows[asked.on] : [] };
}

interface Props { page: DiagramPage; onChanged?: (() => Promise<unknown>) | undefined; notify: (m: string) => void }
function Canvas({ page, onChanged, notify, full, onFull }: Props & Full) {
  const canvasMode = useDark() ? 'dark' : 'light';
  const t = useT();
  const editable = !!onChanged;
  const { drawn, edit, move, tidy, undo, redo } = useDiagram(page, onChanged, notify);
  const { diagram } = drawn;
  const shown = useShown(drawn, editable);
  const surface = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ asText: false, help: false, allTones: false, dragging: false });
  const [tool, setTool] = useState<Tool | null>(null);
  const [fitsAtFirst] = useState(diagram.items.length > 0);
  const moving = shown.nodes.filter((n) => n.dragging);
  const alone = moving.length === 1 ? moving[0] : undefined;
  const guides = alone ? linedUp(drawn, alone).guides : NO_GUIDES;
  const pulled = (nodes: DiagramNode[]) => (nodes.filter((n) => n.dragging).length === 1 ? nodes.map((n) => (n.dragging ? { ...n, position: linedUp(drawn, n).position } : n)) : nodes);
  const { naming, setNaming, nameSoon } = useNaming(shown.nodes);
  const [legendAt, setLegendAt] = useState<LegendAt>(null);
  const fitAfterTidy = useFits(page.layout);
  const leave = () => { if (tool) setTool(null); else if (full) onFull(false); else shown.choose([]); };
  const hands = useHands({ drawn, edit, shown, surface, setNaming, nameSoon, undo, redo, leave });
  const { items, place, run, pointOf } = hands;
  const onTidy = () => { fitAfterTidy(); void tidy(); };
  const menu = useMenu({ hands, surface, setNaming, onTidy });

  const named = {
    rename: (id: string, text: string | null) => {
      setNaming(null);
      const item = diagram.items.find((i) => i.id === id);
      if (item && text?.trim() && text.trim() !== item.title) void edit([{ op: 'change', id, title: text.trim() }]);
      surface.current?.focus();
    },
    relabel: (id: string, text: string | null) => {
      setNaming(null);
      const link = diagram.links.find((l) => edgeId(l) === id);
      if (link && text !== null && text.trim() !== link.label) void edit([{ op: 'link', from: link.from, to: link.to, label: text.trim() }]);
      surface.current?.focus();
    },
    chooseLink: (id: string) => shown.choose([], [id]),
    resize: (id: string, to: { x: number; y: number; width: number; height: number }) => {
      const node = shown.nodes.find((n) => n.id === id);
      const frame = drawn.frames.get(id);
      const parent = node?.parentId ? drawn.frames.get(node.parentId) : undefined;
      const at = frame ? { x: frame.x, y: frame.y } : { x: to.x + (parent?.x ?? 0), y: to.y + (parent?.y ?? 0) };
      void move({ [id]: { ...at, w: Math.round(to.width), h: Math.round(to.height) } });
    },
    edit,
  };
  const live = useRef(named);
  useEffect(() => { live.current = named; });
  const acts = useMemo((): Acts => ({
    editable, naming, name: setNaming,
    rename: (id, text) => live.current.rename(id, text), relabel: (id, text) => live.current.relabel(id, text),
    chooseLink: (id) => live.current.chooseLink(id), resize: (id, to) => live.current.resize(id, to), edit: (ops, next) => live.current.edit(ops, next),
  }), [editable, naming, setNaming]);

  const onKey = (e: KeyboardEvent) => {
    const at = e.target instanceof HTMLElement ? e.target : null;
    if (at?.closest('textarea, input') || (at?.closest('button') && (e.key === 'Enter' || e.key === ' '))) return;
    const combo = comboOf(e);
    const picked = editable ? TOOL_KEYS.find((k) => k.combo === combo) : undefined;
    if (picked || combo === SELECT_KEY) { e.preventDefault(); setTool(picked?.tool ?? null); return; }
    const hit = SHORTCUTS.find((s) => s.combo === combo && (editable || s.reads));
    if (!hit || (hit.act === 'next' && items.length !== 1)) return;
    e.preventDefault();
    run(hit.act);
  };
  const put = (e: { clientX: number; clientY: number }) => { if (!tool) return false; place(tool.kind, { at: pointOf(e), shape: tool.shape }); setTool(null); return true; };
  const onDouble = (e: MouseEvent) => { if (editable && e.target instanceof Element && e.target.classList.contains('react-flow__pane')) place('block', { at: pointOf(e) }); };
  const dropped = (nodes: DiagramNode[]) => {
    setView((v) => ({ ...v, dragging: false }));
    const drop = dropsOf(drawn, nodes.length === 1 ? nodes.map((n) => ({ ...n, position: linedUp(drawn, n).position })) : nodes);
    const stayed = Object.entries(drop.places).every(([id, at]) => drawn.places[id]?.x === at.x && drawn.places[id]?.y === at.y);
    if (drop.ops.length) void edit(drop.ops, drop.places); else if (!stayed) void move(drop.places);
  };
  const asking = (e: Pointed, on: NonNullable<Asked>['on']) => { if (editable) menu.asking(e, on); };

  if (view.asText) return <div className={`diagram as-text${full ? ' full' : ''}`}><div className="dg-bar"><Button size="sm" label={t.diagram.asCanvas} onClick={() => setView((v) => ({ ...v, asText: false }))} /></div><pre className="dg-text">{page.body || t.diagram.empty}</pre></div>;
  return (
    <DiagramActs.Provider value={acts}>
      <div className={`diagram${full ? ' full' : ''}`}>
        <div className={`dg-canvas${tool ? ' placing' : ''}`} ref={surface} role="application" aria-label={t.diagram.canvas} tabIndex={-1} onKeyDown={onKey} onDoubleClick={onDouble}>
          <ReactFlow proOptions={canvasOptions}
            nodes={shown.nodes} edges={shown.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} forceColorMode={canvasMode} fitViewOptions={FIT} minZoom={MIN_ZOOM} connectionMode={ConnectionMode.Loose} connectionRadius={CONNECT_REACH} snapToGrid snapGrid={[GRID, GRID]}
            nodesDraggable={editable} nodesConnectable={editable} edgesReconnectable={editable} deleteKeyCode={null} zoomOnDoubleClick={false}
            onNodesChange={(changes) => shown.changeNodes((list) => pulled(changes.applyTo(list)))} onEdgesChange={(changes) => shown.changeEdges((list) => changes.applyTo(list))}
            onPaneClick={(e) => { if (!put(e)) surface.current?.focus(); }}
            onNodeClick={(e, node) => { if (node.type === 'frame') put(e); }}
            onNodeDoubleClick={(e, node) => { if (!editable) return; if (node.type === 'frame') place('block', { at: pointOf(e) }); else if (node.type === 'item') setNaming(node.id); }}
            onEdgeDoubleClick={(_e, edge) => { if (editable) setNaming(edge.id); }}
            onPaneContextMenu={(e) => asking(e, 'pane')}
            onNodeContextMenu={(e, node) => { if (!items.includes(node.id)) shown.choose([node.id]); asking(e, 'item'); }}
            onEdgeContextMenu={(e, edge) => { shown.choose([], [edge.id]); asking(e, 'link'); }}
            onNodeDragStart={() => setView((v) => ({ ...v, dragging: true }))} onNodeDragStop={(_e, _node, nodes) => dropped(nodes)}
            onConnect={(c) => { if (c.source !== c.target) void edit([{ op: 'link', from: c.source, to: c.target }]); }}
            onConnectEnd={(e, state) => {
              const from = state.fromNode?.id;
              const over = e.target instanceof Element && !e.target.closest('.react-flow__handle') ? e.target.closest('.react-flow__pane, .dg-frame') : null;
              const pointer = 'changedTouches' in e ? e.changedTouches[0] : e;
              if (from && over && pointer && !state.isValid) place('block', { at: pointOf(pointer), from });
            }}
            onReconnect={(old, c) => { const link = old.data?.link; if (link && c.source !== c.target) void edit([{ op: 'unlink', from: link.from, to: link.to }, { op: 'link', from: c.source, to: c.target, label: link.label, tone: link.tone ?? null }]); }}
            isValidConnection={(c) => c.source !== c.target}
          >
            <Background gap={GRID * HALF} />
            <Controls showInteractive={false} />
            {diagram.items.length >= MINIMAP_FROM && <MiniMap pannable zoomable />}
            {editable && <Palette tool={tool} setTool={setTool} can={{ undo: !!undo, redo: !!redo }} run={run} />}
            <Corner editable={editable} full={full} onFull={onFull} setView={setView} onTidy={onTidy} onSave={(as) => { if (surface.current) void savePicture(surface.current, drawn, `diagram-${page.id}`, as); }} />
            {editable && <SelectionBar diagram={diagram} ids={items} show={items.length > 0 && !naming && !view.dragging} edit={edit} run={run} onMark={(n) => setLegendAt({ mark: n })} />}
            <GuideLines guides={guides} />
            {view.help && <KeysHelp editable={editable} />}
            <OpenReadable on={fitsAtFirst} links={diagram.links} />
            {!diagram.items.length && <Panel position="top-center" className="dg-empty">{editable ? t.diagram.emptyHint : t.diagram.empty}</Panel>}
          </ReactFlow>
          {menu.asked && <ContextMenu at={menu.asked.at} rows={menu.rows} onClose={menu.close} />}
        </div>
        <Legend diagram={diagram} edit={editable ? edit : undefined} all={view.allTones} at={legendAt} setAt={setLegendAt} />
      </div>
    </DiagramActs.Provider>
  );
}

export function DiagramFull({ page, notify, onClose }: { page: DiagramPage; notify: (m: string) => void; onClose: () => void }) {
  const t = useT();
  return <FullScreen isOpen onClose={onClose} label={t.diagram.canvas}><ReactFlowProvider><Canvas key={page.id} page={page} notify={notify} full onFull={(full) => { if (!full) onClose(); }} /></ReactFlowProvider></FullScreen>;
}

export function DiagramView(props: Props) {
  const t = useT();
  const [full, setFull] = useState(false);
  return (
    <>
      <ReactFlowProvider><Canvas key={props.page.id} {...props} full={false} onFull={setFull} /></ReactFlowProvider>
      <FullScreen isOpen={full} onClose={() => setFull(false)} label={t.diagram.canvas}><ReactFlowProvider><Canvas key={props.page.id} {...props} full onFull={setFull} /></ReactFlowProvider></FullScreen>
    </>
  );
}
