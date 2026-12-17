import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useT } from './i18n';
import { NavIcon } from './icons';
import { fitted, panBy, zoomAround, ZOOM, type PanView, type Size, type Spot } from './panView';

const ROOM = 32;
const HALF = 2;
const KEY_STEP = 60;
const ZOOM_KEYS: Record<string, number> = { '+': ZOOM.step, '=': ZOOM.step, '-': 1 / ZOOM.step };
const PAN_KEYS: Record<string, Spot> = { ArrowLeft: { x: KEY_STEP, y: 0 }, ArrowRight: { x: -KEY_STEP, y: 0 }, ArrowUp: { x: 0, y: KEY_STEP }, ArrowDown: { x: 0, y: -KEY_STEP } };

export function PanZoom({ size, label, children }: { size: Size; label: string; children: ReactNode }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const grab = useRef<Spot | null>(null);
  const [view, setView] = useState<PanView | null>(null);
  const fit = useCallback(() => { const rect = box.current?.getBoundingClientRect(); if (rect) setView(fitted(size, rect, ROOM)); }, [size]);
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    fit();
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = element.getBoundingClientRect();
      setView((was) => (was ? zoomAround(was, { x: e.clientX - rect.left, y: e.clientY - rect.top }, Math.exp(-e.deltaY * ZOOM.wheel)) : was));
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [fit]);
  const centre = (): Spot => { const rect = box.current?.getBoundingClientRect(); return { x: (rect?.width ?? 0) / HALF, y: (rect?.height ?? 0) / HALF }; };
  const zoomBy = (factor: number) => setView((was) => (was ? zoomAround(was, centre(), factor) : was));
  const down = (e: PointerEvent) => { if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return; grab.current = { x: e.clientX, y: e.clientY }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => {
    const from = grab.current;
    if (!from) return;
    grab.current = { x: e.clientX, y: e.clientY };
    setView((was) => (was ? panBy(was, { x: e.clientX - from.x, y: e.clientY - from.y }) : was));
  };
  const key = (e: KeyboardEvent) => {
    const factor = ZOOM_KEYS[e.key];
    const by = PAN_KEYS[e.key];
    if (e.key === '0') fit();
    else if (factor) zoomBy(factor);
    else if (by) setView((was) => (was ? panBy(was, by) : was));
    else return;
    e.preventDefault();
  };
  return (
    <div ref={box} className="pan-zoom" role="group" aria-label={label} tabIndex={0} onKeyDown={key} onPointerDown={down} onPointerMove={move} onPointerUp={() => { grab.current = null; }} onPointerCancel={() => { grab.current = null; }}>
      <div className="pan-zoom-layer" style={{ width: size.width, height: size.height, transform: view ? `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` : undefined, visibility: view ? 'visible' : 'hidden' }}>{children}</div>
      <div className="pan-zoom-tools">
        <button type="button" className="icon-btn" aria-label={t.diagram.zoomIn} title={t.diagram.zoomIn} onClick={() => zoomBy(ZOOM.step)}><NavIcon name="plus" /></button>
        <button type="button" className="icon-btn" aria-label={t.diagram.zoomOut} title={t.diagram.zoomOut} onClick={() => zoomBy(1 / ZOOM.step)}><NavIcon name="minus" /></button>
        <button type="button" className="icon-btn" aria-label={t.diagram.keys.fit} title={t.diagram.keys.fit} onClick={fit}><NavIcon name="fit" /></button>
      </div>
    </div>
  );
}
