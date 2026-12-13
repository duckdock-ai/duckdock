import { useEffect, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useT } from './i18n';

interface Props {
  name: string;
  edge: 'start' | 'end';
  initial: number; min: number; max: number;
}

const PAGE_ROOM_PX = 320;
const KEY_STEP_PX = 24;

const stored = (name: string) => Number(localStorage.getItem(`duckdock.width.${name}`)) || 0;

export function Resizer({ name, edge, initial, min, max }: Props) {
  const t = useT();
  const [width, setWidth] = useState(() => stored(name) || initial);
  const [dragging, setDragging] = useState(false);
  const clamp = (w: number) => Math.round(Math.max(min, Math.min(max, Math.min(w, window.innerWidth - PAGE_ROOM_PX))));

  useEffect(() => {
    document.documentElement.style.setProperty(`--w-${name}`, `${width}px`);
    if (width === initial) localStorage.removeItem(`duckdock.width.${name}`);
    else localStorage.setItem(`duckdock.width.${name}`, String(width));
  }, [name, width, initial]);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const from = e.clientX;
    const start = width;
    setDragging(true);
    const target = e.currentTarget;
    const move = (ev: globalThis.PointerEvent) => setWidth(clamp(start + (edge === 'end' ? ev.clientX - from : from - ev.clientX)));
    const up = () => { setDragging(false); target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up); };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const grow = edge === 'end' ? 'ArrowRight' : 'ArrowLeft';
    const shrink = edge === 'end' ? 'ArrowLeft' : 'ArrowRight';
    if (e.key === grow) setWidth((w) => clamp(w + KEY_STEP_PX));
    else if (e.key === shrink) setWidth((w) => clamp(w - KEY_STEP_PX));
    else if (e.key === 'Home') setWidth(initial);
    else return;
    e.preventDefault();
  };

  return (
    <div
      className={`resizer ${edge}${dragging ? ' dragging' : ''}`} role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={t.common.resize} title={t.common.resizeHint} aria-valuenow={width} aria-valuemin={min} aria-valuemax={max}
      onPointerDown={onPointerDown} onDoubleClick={() => setWidth(initial)} onKeyDown={onKeyDown}
    />
  );
}
