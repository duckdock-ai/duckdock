import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useT } from './i18n';
import { NavIcon } from './icons';
import { fitted, panBy, readable, zoomAround, ZOOM, type PanView, type Size, type Spot } from './panView';

const ROOM = 32;
const HALF = 2;
const KEY_STEP = 60;
const ZOOM_KEYS: Record<string, number> = { '+': ZOOM.step, '=': ZOOM.step, '-': 1 / ZOOM.step };
const PAN_KEYS: Record<string, Spot> = { ArrowLeft: { x: KEY_STEP, y: 0 }, ArrowRight: { x: -KEY_STEP, y: 0 }, ArrowUp: { x: 0, y: KEY_STEP }, ArrowDown: { x: 0, y: -KEY_STEP } };

export type WheelUse = 'zoom' | 'pinch';
interface PanZoomProps { size: Size; label: string; least?: number; focus?: Spot; wheel?: WheelUse; height?: string; children: ReactNode }

export function PanZoom({ size, label, least = ZOOM.min, focus, wheel = 'zoom', height, children }: PanZoomProps) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const grab = useRef<Spot | null>(null);
  const moved = useRef(false);
  const [view, setView] = useState<PanView | null>(null);
  const change = useCallback((next: (was: PanView) => PanView) => { moved.current = true; setView((was) => (was ? next(was) : was)); }, []);
  const fit = useCallback(() => { const rect = box.current?.getBoundingClientRect(); if (rect) setView(fitted(size, rect, ROOM)); }, [size]);
  const start = useCallback(() => { const rect = box.current?.getBoundingClientRect(); if (rect && !moved.current) setView(readable(size, rect, ROOM, least, focus ?? { x: size.width / HALF, y: size.height / HALF })); }, [size, least, focus]);
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    moved.current = false;
    start();
    const resized = new ResizeObserver(start);
    resized.observe(element);
    const turned = (e: WheelEvent) => {
      if (wheel === 'pinch' && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = element.getBoundingClientRect();
      change((was) => zoomAround(was, { x: e.clientX - rect.left, y: e.clientY - rect.top }, Math.exp(-e.deltaY * ZOOM.wheel)));
    };
    element.addEventListener('wheel', turned, { passive: false });
    return () => { resized.disconnect(); element.removeEventListener('wheel', turned); };
  }, [start, wheel, change]);
  const centre = (): Spot => { const rect = box.current?.getBoundingClientRect(); return { x: (rect?.width ?? 0) / HALF, y: (rect?.height ?? 0) / HALF }; };
  const zoomBy = (factor: number) => change((was) => zoomAround(was, centre(), factor));
  const showAll = () => { moved.current = true; fit(); };
  const down = (e: PointerEvent) => { if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return; grab.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => {
    const from = grab.current;
    if (!from) return;
    grab.current = { x: e.clientX, y: e.clientY };
    change((was) => panBy(was, { x: e.clientX - from.x, y: e.clientY - from.y }));
  };
  const key = (e: KeyboardEvent) => {
    const factor = ZOOM_KEYS[e.key];
    const by = PAN_KEYS[e.key];
    if (e.key === '0') showAll();
    else if (factor) zoomBy(factor);
    else if (by) change((was) => panBy(was, by));
    else return;
    e.preventDefault();
  };
  return (
    <div ref={box} className="pan-zoom" style={height ? { height } : undefined} role="group" aria-label={label} tabIndex={0} onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}>
      <div className="pan-zoom-layer" style={{ width: size.width, height: size.height, transform: view ? `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` : undefined, visibility: view ? 'visible' : 'hidden' }}>{children}</div>
      <div className="pan-zoom-tools">
        <button type="button" className="icon-btn" aria-label={t.diagram.zoomIn} title={t.diagram.zoomIn} onClick={() => zoomBy(ZOOM.step)}><NavIcon name="plus" /></button>
        <button type="button" className="icon-btn" aria-label={t.diagram.zoomOut} title={t.diagram.zoomOut} onClick={() => zoomBy(1 / ZOOM.step)}><NavIcon name="minus" /></button>
        <button type="button" className="icon-btn" aria-label={t.diagram.keys.fit} title={t.diagram.keys.fit} onClick={showAll}><NavIcon name="fit" /></button>
      </div>
    </div>
  );
}
