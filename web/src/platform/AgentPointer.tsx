import { useEffect, useRef, useState } from 'react';
import type { PointAct, PointKind } from '../../../server/src/platform/pointer.shared';
import { useT } from './i18n';
import { bandScroll, pointerStep, TRAVEL_MS } from './pace';

const POINT = 'duckdock-point';
export const POINTED = 'duckdock-pointed';
const POINT_ATTR = 'data-point';
const DOOR_ATTR = 'data-point-door';
const FRESH_MS = 8000;
const DWELL_MS = 2200;
const LINGER_MS = 4000;
const REACH = { x: 120, y: 36 };
const RING_PAD = 4;
const HOME = '.mainchat';

export interface Aim { kind: PointKind; id: string; act: PointAct; text?: string; go?: () => void; after?: () => void; shownFirst?: boolean; dwell?: number | (() => number) }
const keyOf = (kind: PointKind, id: string) => `${kind}:${id}`;
export const pointMark = (kind: PointKind, id: string) => ({ [POINT_ATTR]: keyOf(kind, id) });
export const pointDoor = (kind: PointKind) => ({ [DOOR_ATTR]: kind });
export const pointAt = (aim: Aim) => window.dispatchEvent(new CustomEvent<Aim>(POINT, { detail: aim }));
export const isMarked = (kind: PointKind, id: string) => document.querySelector(`[${POINT_ATTR}="${CSS.escape(keyOf(kind, id))}"]`) !== null;
const find = (aim: Aim) => document.querySelector(`[${POINT_ATTR}="${CSS.escape(keyOf(aim.kind, aim.id))}"]`);
const doorOf = (aim: Aim) => find(aim) ?? document.querySelector(`[${DOOR_ATTR}="${aim.kind}"]`);
const SETTLED_FRAMES = 2;
export const POINT_CLEAR = 'duckdock-point-clear';
export const pointClear = () => window.dispatchEvent(new Event(POINT_CLEAR));
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const dwellOf = (aim: Aim) => (typeof aim.dwell === 'function' ? aim.dwell() : aim.dwell ?? DWELL_MS);

function scrollerOf(el: Element): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at);
    if ((overflowY === 'auto' || overflowY === 'scroll') && at.scrollHeight > at.clientHeight) return at;
  }
  return null;
}
function coveredTop(scroller: HTMLElement, top: number): number {
  let covered = 0;
  for (const one of scroller.querySelectorAll(':scope > *, :scope > * > *, :scope > * > * > *')) {
    if (getComputedStyle(one).position !== 'sticky') continue;
    const r = one.getBoundingClientRect();
    if (r.top <= top + 1 && r.height > 0) covered = Math.max(covered, r.bottom - top);
  }
  return covered;
}
function scrollToBand(el: Element, settled: () => void): () => void {
  const scroller = scrollerOf(el);
  if (!scroller) { settled(); return () => undefined; }
  const box = scroller.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const next = bandScroll({ top: box.top, height: scroller.clientHeight, scrollTop: scroller.scrollTop, covered: coveredTop(scroller, box.top) }, { top: r.top, height: r.height });
  if (next === null) { settled(); return () => undefined; }
  scroller.scrollTo({ top: next, behavior: reducedMotion() ? 'auto' : 'smooth' });
  let frame = 0;
  let last = -1;
  let still = 0;
  const check = () => {
    still = scroller.scrollTop === last ? still + 1 : 0;
    last = scroller.scrollTop;
    if (still >= SETTLED_FRAMES) { settled(); return; }
    frame = requestAnimationFrame(check);
  };
  frame = requestAnimationFrame(check);
  return () => cancelAnimationFrame(frame);
}

const queued = (waiting: Aim[], aim: Aim) => (aim.act === 'opens' ? [...waiting.filter((x, i) => i === 0 || x.act !== 'opens'), aim] : [...waiting, aim]);

interface Parts { cursor: HTMLDivElement | null; ring: HTMLDivElement | null }
function place({ cursor, ring }: Parts, el: Element) {
  const r = el.getBoundingClientRect();
  if (cursor) cursor.style.transform = `translate(${r.left + Math.min(r.width / 2, REACH.x)}px, ${r.top + Math.min(r.height / 2, REACH.y)}px)`;
  if (!ring) return;
  ring.style.transform = `translate(${r.left - RING_PAD}px, ${r.top - RING_PAD}px)`;
  ring.style.width = `${r.width + RING_PAD * 2}px`;
  ring.style.height = `${r.height + RING_PAD * 2}px`;
}

function raise(layer: HTMLDivElement | null) {
  if (!layer?.isConnected) return;
  if (layer.matches(':popover-open')) layer.hidePopover();
  layer.showPopover();
}

function startFromHome(cursor: HTMLDivElement | null) {
  const home = document.querySelector(HOME)?.getBoundingClientRect();
  if (!cursor || !home) return;
  cursor.style.transition = 'none';
  cursor.style.transform = `translate(${home.left + home.width / 2}px, ${home.bottom - REACH.y}px)`;
  cursor.getBoundingClientRect();
  cursor.style.transition = '';
}

export function AgentPointer() {
  const t = useT();
  const [waiting, setWaiting] = useState<Aim[]>([]);
  const aim = waiting[0] ?? null;
  const [out, setOut] = useState(false);
  const [landed, setLanded] = useState(false);
  const cursor = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onPoint = (e: Event) => setWaiting((w) => queued(w, (e as CustomEvent<Aim>).detail));
    const onClear = () => setWaiting([]);
    window.addEventListener(POINT, onPoint);
    window.addEventListener(POINT_CLEAR, onClear);
    return () => { window.removeEventListener(POINT, onPoint); window.removeEventListener(POINT_CLEAR, onClear); };
  }, []);
  useEffect(() => {
    if (aim || !out) return undefined;
    const leave = setTimeout(() => setOut(false), LINGER_MS);
    return () => clearTimeout(leave);
  }, [aim, out]);
  useEffect(() => {
    if (!aim) return undefined;
    raise(layer.current);
    const wanted = aim;
    let frame = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let arrive: ReturnType<typeof setTimeout> | undefined;
    let reached: ReturnType<typeof setTimeout> | undefined;
    let missing: ReturnType<typeof setTimeout> | undefined;
    let unscroll: () => void = () => undefined;
    const next = () => { setLanded(false); setWaiting((w) => w.slice(1)); };
    const watcher = new MutationObserver(() => land());
    const come = (el: Element) => {
      setOut((was) => { if (!was) startFromHome(cursor.current); return true; });
      place({ cursor: cursor.current, ring: ring.current }, el);
    };
    const follow = (el: Element) => {
      if (!el.isConnected) { next(); return; }
      place({ cursor: cursor.current, ring: ring.current }, el);
      frame = requestAnimationFrame(() => follow(el));
    };
    function land() {
      const el = find(wanted);
      if (!el) return;
      watcher.disconnect();
      clearTimeout(missing);
      unscroll = scrollToBand(el, () => {
        come(el);
        setLanded(true);
        follow(el);
        const step = pointerStep(dwellOf(wanted));
        reached = setTimeout(() => wanted.after?.(), step.actsAt);
        rest = setTimeout(next, step.leavesAt);
      });
    }
    const giveUp = () => { watcher.disconnect(); wanted.after?.(); next(); };
    const watch = () => { missing = setTimeout(giveUp, FRESH_MS); watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [POINT_ATTR] }); land(); };
    const door = wanted.shownFirst && wanted.go ? doorOf(wanted) : null;
    if (door) {
      come(door);
      arrive = setTimeout(() => { wanted.go?.(); watch(); }, TRAVEL_MS);
    } else {
      if (!find(wanted)) wanted.go?.();
      watch();
    }
    return () => { watcher.disconnect(); unscroll(); cancelAnimationFrame(frame); clearTimeout(rest); clearTimeout(arrive); clearTimeout(reached); clearTimeout(missing); };
  }, [aim]);
  return (
    <div ref={layer} popover="manual" className={`agent-pointer${out ? ' on' : ''}${landed ? ' landed' : ''}`} aria-hidden>
      <div className="agent-ring" ref={ring} />
      <div className="agent-cursor" ref={cursor}>
        <svg viewBox="0 0 20 20" width="20" height="20"><path d="M3 2l13 6.5-5.6 1.7L8.6 16z" /></svg>
        {aim && <span className="agent-tag">{aim.text ?? t.pointer.says(t.chat.agent, t.pointer.acts[aim.act])}</span>}
      </div>
    </div>
  );
}
