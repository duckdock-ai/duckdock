import { useEffect, useRef, useState } from 'react';
import type { PointAct, PointKind } from '../../../server/src/platform/pointer.shared';
import { useT } from './i18n';

const POINT = 'duckdock-point';
const POINT_ATTR = 'data-point';
const DOOR_ATTR = 'data-point-door';
const FRESH_MS = 8000;
const DWELL_MS = 2200;
const TRAVEL_MS = 650;
const LINGER_MS = 4000;
const REACH = { x: 120, y: 36 };
const RING_PAD = 4;
const HOME = '.mainchat';

export interface Aim { kind: PointKind; id: string; act: PointAct; text?: string; go?: () => void; shownFirst?: boolean; dwell?: number }
const keyOf = (kind: PointKind, id: string) => `${kind}:${id}`;
export const pointMark = (kind: PointKind, id: string) => ({ [POINT_ATTR]: keyOf(kind, id) });
export const pointDoor = (kind: PointKind) => ({ [DOOR_ATTR]: kind });
export const pointAt = (aim: Aim) => window.dispatchEvent(new CustomEvent<Aim>(POINT, { detail: aim }));
const find = (aim: Aim) => document.querySelector(`[${POINT_ATTR}="${CSS.escape(keyOf(aim.kind, aim.id))}"]`);
const doorOf = (aim: Aim) => find(aim) ?? document.querySelector(`[${DOOR_ATTR}="${aim.kind}"]`);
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
  useEffect(() => {
    const onPoint = (e: Event) => setWaiting((w) => queued(w, (e as CustomEvent<Aim>).detail));
    window.addEventListener(POINT, onPoint);
    return () => window.removeEventListener(POINT, onPoint);
  }, []);
  useEffect(() => {
    if (aim || !out) return undefined;
    const leave = setTimeout(() => setOut(false), LINGER_MS);
    return () => clearTimeout(leave);
  }, [aim, out]);
  useEffect(() => {
    if (!aim) return undefined;
    const wanted = aim;
    const asked = Date.now();
    let frame = 0;
    let rest: ReturnType<typeof setTimeout> | undefined;
    let arrive: ReturnType<typeof setTimeout> | undefined;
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
      if (!el) { if (Date.now() - asked > FRESH_MS) { watcher.disconnect(); next(); } return; }
      watcher.disconnect();
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      come(el);
      setLanded(true);
      follow(el);
      rest = setTimeout(next, wanted.dwell ?? DWELL_MS);
    }
    const watch = () => { watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: [POINT_ATTR] }); land(); };
    const door = wanted.shownFirst && wanted.go ? doorOf(wanted) : null;
    if (door) {
      come(door);
      arrive = setTimeout(() => { wanted.go?.(); watch(); }, TRAVEL_MS);
    } else {
      if (!find(wanted)) wanted.go?.();
      watch();
    }
    return () => { watcher.disconnect(); cancelAnimationFrame(frame); clearTimeout(rest); clearTimeout(arrive); };
  }, [aim]);
  return (
    <div className={`agent-pointer${out ? ' on' : ''}${landed ? ' landed' : ''}`} aria-hidden>
      <div className="agent-ring" ref={ring} />
      <div className="agent-cursor" ref={cursor}>
        <svg viewBox="0 0 20 20" width="20" height="20"><path d="M3 2l13 6.5-5.6 1.7L8.6 16z" /></svg>
        {aim && <span className="agent-tag">{aim.text ?? t.pointer.says(t.chat.agent, t.pointer.acts[aim.act])}</span>}
      </div>
    </div>
  );
}
