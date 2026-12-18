import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type Simulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force';
import { linkedPages } from '../../../server/src/knowledge/links.shared';

export interface GraphPage { id: string; title: string; kind: string; body: string; parent_id: string | null; status: string }
interface Node extends SimulationNodeDatum { id: string; title: string; kind: string; obsolete: boolean; degree: number; x: number; y: number }
interface Link extends SimulationLinkDatum<Node> { nested: boolean }

export interface GraphLabels {
  filters: string; search: string; orphans: string; nested: string; obsolete: string; local: string; depth: string;
  display: string; nodeSize: string; textFade: string;
  forces: string; center: string; repel: string; linkForce: string; linkDistance: string;
  reset: string; fit: string; link: string; nestedLink: string; count: (pages: number, links: number) => string; empty: string;
}

interface Settings { panel: boolean; orphans: boolean; nested: boolean; obsolete: boolean; local: boolean; depth: number; nodeSize: number; textFade: number; center: number; repel: number; linkForce: number; linkDistance: number }
const DEFAULTS: Settings = { panel: false, orphans: true, nested: true, obsolete: true, local: false, depth: 2, nodeSize: 1, textFade: 0.9, center: 0.06, repel: 320, linkForce: 0.5, linkDistance: 90 };
const STORE = 'duckdock-graph';
const PANEL_WIDTH = 270;
const ZOOM_MIN = 0.15, ZOOM_MAX = 4, CLICK_SLACK = 4, FIT_PAD = 70;
const FIT_ZOOM_MAX = 1.6;
const WIDE_VIEW_PX = 700;
const PICK_REACH = 6;
const ZOOM_SPEED_PINCH = 0.01;
const ZOOM_SPEED_WHEEL = 0.0018;
const DEPTH_MAX = 4;

const SEED_TURN = 2.4;
const SEED_RADIUS = 60;
const SEED_RADIUS_STEP = 6;
const REPEL_REACH = 900;
const COLLIDE_GAP = 6;
const FIT_BELOW_ALPHA = 0.25;
const RETUNE_ALPHA = 0.5;
const DRAG_ALPHA = 0.3;
const CENTER_MAX = 0.3;
const CENTER_STEP = 0.01;
const REPEL_MIN = 40;
const REPEL_MAX = 1200;
const REPEL_STEP = 20;
const LINK_FORCE_STEP = 0.05;
const LINK_DISTANCE_MIN = 30;
const LINK_DISTANCE_MAX = 300;
const LINK_DISTANCE_STEP = 10;

const NODE_RADIUS_BASE = 4;
const NODE_RADIUS_PER_LINK = 2.4;
const NODE_RADIUS_GROWTH_MAX = 10;
const NODE_ALPHA_FADED = 0.15;
const NODE_ALPHA_OBSOLETE = 0.45;
const OPEN_RING_GAP = 3;
const LINK_ALPHA_LIT = 0.95;
const LINK_ALPHA_FADED = 0.08;
const LINK_ALPHA = 0.32;
const LINK_WIDTH_LIT = 1.6;
const NESTED_DASH = 4;
const TITLE_FADE_FROM = 0.6;
const TITLE_FADE_SPAN = 0.35;
const TITLE_ALPHA = 0.85;
const TITLE_ALPHA_SKIP = 0.05;
const TITLE_FONT_PX = 12;
const TITLE_WEIGHT = 400;
const TITLE_WEIGHT_STRONG = 600;
const TITLE_CHARS = 40;
const TITLE_GAP = 4;
const NODE_SIZE_MIN = 0.5;
const NODE_SIZE_MAX = 2.5;
const NODE_SIZE_STEP = 0.1;
const TEXT_FADE_MIN = 0.2;
const TEXT_FADE_MAX = 3;
const TEXT_FADE_STEP = 0.1;
const radius = (n: Node, size: number) => (NODE_RADIUS_BASE + Math.min(NODE_RADIUS_GROWTH_MAX, Math.sqrt(n.degree) * NODE_RADIUS_PER_LINK)) * size;
const loadSettings = (): Settings => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') }; } catch { return DEFAULTS; } };

type Filters = Pick<Settings, 'orphans' | 'nested' | 'obsolete' | 'local' | 'depth'>;
interface Tie { a: string; b: string; nested: boolean }
interface Shown { nodes: Omit<Node, keyof SimulationNodeDatum>[]; links: Tie[] }

function reached(from: string, links: Tie[], depth: number): Set<string> {
  const keep = new Set([from]);
  let edge = [from];
  for (let step = 0; step < depth && edge.length; step++) {
    const next: string[] = [];
    const visit = (at: string, to: string) => { if (edge.includes(at) && !keep.has(to)) { keep.add(to); next.push(to); } };
    for (const l of links) { visit(l.a, l.b); visit(l.b, l.a); }
    edge = next;
  }
  return keep;
}

function shownGraph(pages: GraphPage[], filters: Filters, current: string | null): Shown {
  const visible = pages.filter((p) => filters.obsolete || p.status !== 'obsolete');
  const ids = new Set(visible.map((p) => p.id));
  let links: Tie[] = [];
  for (const p of visible) {
    if (filters.nested && p.parent_id && ids.has(p.parent_id)) links.push({ a: p.parent_id, b: p.id, nested: true });
    for (const to of linkedPages(p.body)) if (ids.has(to) && to !== p.id) links.push({ a: p.id, b: to, nested: false });
  }
  const keep = filters.local && current && ids.has(current) ? reached(current, links, filters.depth) : ids;
  links = links.filter((l) => keep.has(l.a) && keep.has(l.b));
  const degree = new Map<string, number>();
  for (const l of links) { degree.set(l.a, (degree.get(l.a) ?? 0) + 1); degree.set(l.b, (degree.get(l.b) ?? 0) + 1); }
  const nodes = visible.filter((p) => keep.has(p.id) && (filters.orphans || (degree.get(p.id) ?? 0) > 0 || p.id === current));
  const left = new Set(nodes.map((n) => n.id));
  return { nodes: nodes.map((p) => ({ id: p.id, title: p.title, kind: p.kind, obsolete: p.status === 'obsolete', degree: degree.get(p.id) ?? 0 })), links: links.filter((l) => left.has(l.a) && left.has(l.b)) };
}

interface Look { settings: Settings; current: string | null; query: string; onOpen: (id: string) => void }
interface Graph {
  nodes: Node[]; links: Link[]; hover: Node | null;
  sim: Simulation<Node, Link> | null;
  placed: Map<string, { x: number; y: number }>;
  view: { x: number; y: number; k: number; fitted: boolean };
  frame: number;
  look: Look;
}

function simulate(g: Graph, shown: Shown, onTick: (alpha: number) => void): Simulation<Node, Link> {
  const nodes: Node[] = shown.nodes.map((n, i) => {
    const at = g.placed.get(n.id);
    const angle = i * SEED_TURN;
    return { ...n, x: at?.x ?? Math.cos(angle) * (SEED_RADIUS + i * SEED_RADIUS_STEP), y: at?.y ?? Math.sin(angle) * (SEED_RADIUS + i * SEED_RADIUS_STEP) };
  });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const links: Link[] = shown.links.flatMap((l) => { const source = byId.get(l.a), target = byId.get(l.b); return source && target ? [{ source, target, nested: l.nested }] : []; });
  g.nodes = nodes; g.links = links; g.hover = null;
  const s = g.look.settings;
  const simulation = forceSimulation<Node, Link>(nodes)
    .force('link', forceLink<Node, Link>(links).distance(s.linkDistance).strength(s.linkForce))
    .force('charge', forceManyBody<Node>().strength(-s.repel).distanceMax(REPEL_REACH))
    .force('x', forceX<Node>(0).strength(s.center))
    .force('y', forceY<Node>(0).strength(s.center))
    .force('collide', forceCollide<Node>((n) => radius(n, s.nodeSize) + COLLIDE_GAP))
    .on('tick', () => {
      for (const n of nodes) g.placed.set(n.id, { x: n.x, y: n.y });
      onTick(simulation.alpha());
    });
  g.sim = simulation;
  return simulation;
}

function retune(simulation: Simulation<Node, Link>, settings: Pick<Settings, 'linkDistance' | 'linkForce' | 'repel' | 'center' | 'nodeSize'>) {
  (simulation.force('link') as ReturnType<typeof forceLink<Node, Link>>).distance(settings.linkDistance).strength(settings.linkForce);
  (simulation.force('charge') as ReturnType<typeof forceManyBody<Node>>).strength(-settings.repel);
  (simulation.force('x') as ReturnType<typeof forceX<Node>>).strength(settings.center);
  (simulation.force('y') as ReturnType<typeof forceY<Node>>).strength(settings.center);
  (simulation.force('collide') as ReturnType<typeof forceCollide<Node>>).radius((n) => radius(n, settings.nodeSize) + COLLIDE_GAP);
  simulation.alpha(RETUNE_ALPHA).restart();
}

function fitted(nodes: Node[], el: HTMLElement): Graph['view'] | null {
  if (!nodes.length) return null;
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const w = el.clientWidth - (el.clientWidth > WIDE_VIEW_PX ? PANEL_WIDTH : 0), h = el.clientHeight;
  const k = Math.max(ZOOM_MIN, Math.min(FIT_ZOOM_MAX, (w - FIT_PAD * 2) / Math.max(1, maxX - minX), (h - FIT_PAD * 2) / Math.max(1, maxY - minY)));
  return { k, x: w / 2 - ((minX + maxX) / 2) * k, y: h / 2 - ((minY + maxY) / 2) * k, fitted: true };
}

interface Pen {
  ctx: CanvasRenderingContext2D; k: number;
  ink: string; soft: string; accent: string; purple: string;
  hover: Node | null; near: Set<string>; words: string; faded: (n: Node) => boolean;
}

function paintLinks(pen: Pen, links: Link[]) {
  const { ctx, k, hover, words, faded } = pen;
  for (const l of links) {
    const a = l.source as Node, b = l.target as Node;
    const lit = hover !== null && (a.id === hover.id || b.id === hover.id);
    ctx.globalAlpha = lit ? LINK_ALPHA_LIT : hover || (words && (faded(a) || faded(b))) ? LINK_ALPHA_FADED : LINK_ALPHA;
    ctx.strokeStyle = lit ? pen.accent : pen.soft;
    ctx.lineWidth = (lit ? LINK_WIDTH_LIT : 1) / k;
    ctx.setLineDash(l.nested ? [NESTED_DASH / k, NESTED_DASH / k] : []);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  }
  ctx.setLineDash([]);
}

function paintNodes(pen: Pen, nodes: Node[], look: Look) {
  const { ctx, k, hover, accent } = pen;
  for (const n of nodes) {
    const r = radius(n, look.settings.nodeSize);
    ctx.globalAlpha = pen.faded(n) ? NODE_ALPHA_FADED : n.obsolete ? NODE_ALPHA_OBSOLETE : 1;
    ctx.fillStyle = n.id === hover?.id ? accent : n.kind === 'plan' ? accent : n.kind === 'decision' ? pen.purple : pen.soft;
    ctx.beginPath(); ctx.arc(n.x, n.y, r, 0, Math.PI * 2); ctx.fill();
    if (n.id === look.current) { ctx.strokeStyle = pen.ink; ctx.lineWidth = 2 / k; ctx.beginPath(); ctx.arc(n.x, n.y, r + OPEN_RING_GAP / k, 0, Math.PI * 2); ctx.stroke(); }
  }
}

function paintTitles(pen: Pen, nodes: Node[], look: Look) {
  const { ctx, k, hover, near, words, faded } = pen;
  const fade = Math.max(0, Math.min(1, (k - look.settings.textFade * TITLE_FADE_FROM) / TITLE_FADE_SPAN));
  ctx.textAlign = 'center'; ctx.textBaseline = 'top';
  for (const n of nodes) {
    const strong = hover !== null && near.has(n.id);
    const matched = words !== '' && !faded(n);
    const alpha = strong || matched || n.id === look.current ? 1 : faded(n) ? 0 : fade * TITLE_ALPHA;
    if (alpha < TITLE_ALPHA_SKIP) continue;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = pen.ink;
    ctx.font = `${strong || n.id === look.current ? TITLE_WEIGHT_STRONG : TITLE_WEIGHT} ${TITLE_FONT_PX / k}px system-ui, sans-serif`;
    ctx.fillText(n.title.length > TITLE_CHARS ? `${n.title.slice(0, TITLE_CHARS - 1)}…` : n.title, n.x, n.y + radius(n, look.settings.nodeSize) + TITLE_GAP / k);
  }
}

function paint(el: HTMLCanvasElement, g: Graph) {
  const ctx = el.getContext('2d');
  if (!ctx) return;
  const { nodes, links, hover, look, view: v } = g;
  const css = getComputedStyle(el);
  const color = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const ratio = window.devicePixelRatio || 1;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, el.width, el.height);
  ctx.translate(v.x, v.y);
  ctx.scale(v.k, v.k);
  const words = look.query.trim().toLowerCase();
  const near = new Set<string>();
  if (hover) { near.add(hover.id); for (const l of links) { const a = l.source as Node, b = l.target as Node; if (a.id === hover.id) near.add(b.id); if (b.id === hover.id) near.add(a.id); } }
  const faded = (n: Node) => (hover ? !near.has(n.id) : words ? !n.title.toLowerCase().includes(words) : false);
  const pen: Pen = { ctx, k: v.k, ink: color('--color-text-primary', '#fff'), soft: color('--color-text-secondary', '#9e9e9e'), accent: color('--color-accent', '#6aa3ff'), purple: color('--color-text-purple', '#c9a0ff'), hover, near, words, faded };
  paintLinks(pen, links);
  paintNodes(pen, nodes, look);
  paintTitles(pen, nodes, look);
  ctx.globalAlpha = 1;
}

function watchPointer(c: HTMLCanvasElement, g: Graph, draw: () => void): () => void {
  const point = (ev: { clientX: number; clientY: number }) => { const r = c.getBoundingClientRect(); const v = g.view; return { sx: ev.clientX - r.left, sy: ev.clientY - r.top, x: (ev.clientX - r.left - v.x) / v.k, y: (ev.clientY - r.top - v.y) / v.k }; };
  const pick = (x: number, y: number) => {
    const reach = PICK_REACH / g.view.k;
    let best: Node | null = null, bestD = Infinity;
    for (const n of g.nodes) { const d = Math.hypot(n.x - x, n.y - y) - radius(n, g.look.settings.nodeSize); if (d < reach && d < bestD) { best = n; bestD = d; } }
    return best;
  };
  let press: { sx: number; sy: number; vx: number; vy: number; node: Node | null; moved: boolean } | null = null;
  const down = (ev: PointerEvent) => {
    const p = point(ev);
    press = { sx: p.sx, sy: p.sy, vx: g.view.x, vy: g.view.y, node: pick(p.x, p.y), moved: false };
    c.setPointerCapture(ev.pointerId);
  };
  const move = (ev: PointerEvent) => {
    const p = point(ev);
    if (!press) {
      const over = pick(p.x, p.y);
      if (over !== g.hover) { g.hover = over; c.style.cursor = over ? 'pointer' : 'grab'; draw(); }
      return;
    }
    if (!press.moved && Math.hypot(p.sx - press.sx, p.sy - press.sy) < CLICK_SLACK) return;
    press.moved = true;
    if (press.node) {
      press.node.fx = p.x; press.node.fy = p.y;
      g.hover = press.node;
      g.sim?.alphaTarget(DRAG_ALPHA).restart();
    } else {
      g.view = { ...g.view, x: press.vx + p.sx - press.sx, y: press.vy + p.sy - press.sy, fitted: true };
      c.style.cursor = 'grabbing';
      draw();
    }
  };
  const up = (ev: PointerEvent) => {
    if (!press) return;
    const was = press;
    press = null;
    c.releasePointerCapture(ev.pointerId);
    if (was.node) {
      was.node.fx = null; was.node.fy = null;
      g.sim?.alphaTarget(0);
      if (!was.moved) g.look.onOpen(was.node.id);
    }
    c.style.cursor = g.hover ? 'pointer' : 'grab';
  };
  const wheel = (ev: WheelEvent) => {
    ev.preventDefault();
    const p = point(ev), v = g.view;
    const k = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, v.k * Math.exp(-ev.deltaY * (ev.ctrlKey ? ZOOM_SPEED_PINCH : ZOOM_SPEED_WHEEL))));
    g.view = { k, x: p.sx - p.x * k, y: p.sy - p.y * k, fitted: true };
    draw();
  };
  const leave = () => { if (!press && g.hover) { g.hover = null; draw(); } };
  c.addEventListener('pointerdown', down); c.addEventListener('pointermove', move); c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  c.addEventListener('wheel', wheel, { passive: false }); c.addEventListener('pointerleave', leave);
  return () => { c.removeEventListener('pointerdown', down); c.removeEventListener('pointermove', move); c.removeEventListener('pointerup', up); c.removeEventListener('pointercancel', up); c.removeEventListener('wheel', wheel); c.removeEventListener('pointerleave', leave); };
}

interface PanelProps { settings: Settings; set: (change: Partial<Settings>) => void; onReset: () => void; query: string; onQuery: (q: string) => void; onFit: () => void; labels: GraphLabels }
function GraphPanel({ settings, set, onReset, query, onQuery, onFit, labels }: PanelProps) {
  const { panel } = settings;
  const slider = (label: string, key: keyof Settings, min: number, max: number, step: number) => (
    <label className="graph-slider">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={settings[key] as number} onChange={(e) => set({ [key]: Number(e.target.value) } as Partial<Settings>)} />
    </label>
  );
  const check = (label: string, key: keyof Settings) => (
    <label className="graph-check"><input type="checkbox" checked={settings[key] as boolean} onChange={(e) => set({ [key]: e.target.checked } as Partial<Settings>)} /> <span>{label}</span></label>
  );
  return (
    <div className={`graph-panel${panel ? '' : ' closed'}`}>
      <div className="graph-panel-head">
        <button onClick={() => set({ panel: !panel })} aria-expanded={panel}>{panel ? '▾' : '▸'} {labels.filters}</button>
        <button onClick={onFit}>{labels.fit}</button>
      </div>
      {panel && (
        <>
          <input className="tree-search" type="search" value={query} onChange={(e) => onQuery(e.target.value)} placeholder={labels.search} aria-label={labels.search} />
          {check(labels.orphans, 'orphans')}
          {check(labels.nested, 'nested')}
          {check(labels.obsolete, 'obsolete')}
          {check(labels.local, 'local')}
          {settings.local && slider(labels.depth, 'depth', 1, DEPTH_MAX, 1)}
          <div className="graph-group">{labels.display}</div>
          {slider(labels.nodeSize, 'nodeSize', NODE_SIZE_MIN, NODE_SIZE_MAX, NODE_SIZE_STEP)}
          {slider(labels.textFade, 'textFade', TEXT_FADE_MIN, TEXT_FADE_MAX, TEXT_FADE_STEP)}
          <div className="graph-group">{labels.forces}</div>
          {slider(labels.center, 'center', 0, CENTER_MAX, CENTER_STEP)}
          {slider(labels.repel, 'repel', REPEL_MIN, REPEL_MAX, REPEL_STEP)}
          {slider(labels.linkForce, 'linkForce', 0, 1, LINK_FORCE_STEP)}
          {slider(labels.linkDistance, 'linkDistance', LINK_DISTANCE_MIN, LINK_DISTANCE_MAX, LINK_DISTANCE_STEP)}
          <button className="graph-reset" onClick={onReset}>{labels.reset}</button>
        </>
      )}
    </div>
  );
}

export function KnowledgeGraph({ pages, current, onOpen, labels }: { pages: GraphPage[]; current: string | null; onOpen: (id: string) => void; labels: GraphLabels }) {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [query, setQuery] = useState('');
  const set = (change: Partial<Settings>) => setSettings((s) => { const next = { ...s, ...change }; localStorage.setItem(STORE, JSON.stringify(next)); return next; });

  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const graph = useRef<Graph>({ nodes: [], links: [], hover: null, sim: null, placed: new Map(), view: { x: 0, y: 0, k: 1, fitted: false }, frame: 0, look: { settings, current, query, onOpen } });
  useEffect(() => { graph.current.look = { settings, current, query, onOpen }; });

  const { obsolete, nested, local, depth, orphans } = settings;
  const shown = useMemo(() => shownGraph(pages, { obsolete, nested, local, depth, orphans }, current), [pages, obsolete, nested, local, depth, orphans, current]);

  const draw = useCallback(() => {
    const g = graph.current;
    cancelAnimationFrame(g.frame);
    g.frame = requestAnimationFrame(() => { if (canvas.current) paint(canvas.current, g); });
  }, []);
  const fit = useCallback(() => {
    const view = box.current && fitted(graph.current.nodes, box.current);
    if (!view) return;
    graph.current.view = view;
    draw();
  }, [draw]);

  useEffect(() => {
    const g = graph.current;
    const simulation = simulate(g, shown, (alpha) => {
      if (!g.view.fitted && alpha < FIT_BELOW_ALPHA) fit();
      draw();
    });
    return () => { simulation.stop(); };
  }, [shown, draw, fit]);

  const { linkDistance, linkForce, repel, center, nodeSize, textFade } = settings;
  useEffect(() => {
    if (graph.current.sim) retune(graph.current.sim, { linkDistance, linkForce, repel, center, nodeSize });
  }, [linkDistance, linkForce, repel, center, nodeSize]);

  useEffect(() => { draw(); }, [draw, query, current, textFade]);

  useEffect(() => {
    const el = box.current, c = canvas.current;
    if (!el || !c) return;
    const size = () => {
      const ratio = window.devicePixelRatio || 1;
      c.width = el.clientWidth * ratio; c.height = el.clientHeight * ratio;
      c.style.width = `${el.clientWidth}px`; c.style.height = `${el.clientHeight}px`;
      const g = graph.current;
      if (!g.view.fitted) g.view = { ...g.view, x: el.clientWidth / 2, y: el.clientHeight / 2 };
      draw();
    };
    size();
    const watch = new ResizeObserver(size);
    watch.observe(el);
    return () => watch.disconnect();
  }, [draw]);

  useEffect(() => (canvas.current ? watchPointer(canvas.current, graph.current, draw) : undefined), [draw]);

  return (
    <div className="knowledge-graph" ref={box}>
      <canvas ref={canvas} aria-label={labels.count(shown.nodes.length, shown.links.length)} />
      {shown.nodes.length === 0 && <div className="graph-empty">{labels.empty}</div>}
      <div className="graph-bar">
        <span>{labels.count(shown.nodes.length, shown.links.length)}</span>
        <span><i className="solid" /> {labels.link}</span>
        <span><i className="dashed" /> {labels.nestedLink}</span>
      </div>
      <GraphPanel settings={settings} set={set} onReset={() => { localStorage.removeItem(STORE); setSettings(DEFAULTS); }} query={query} onQuery={setQuery} onFit={fit} labels={labels} />
    </div>
  );
}
