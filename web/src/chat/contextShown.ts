import { useEffect, useSyncExternalStore } from 'react';
import { CONTEXT_MARK } from '../../../server/src/chat/contextItems.shared';
import { POINTED } from '../platform/AgentPointer';

const KEPT = 'duckdock.context-panel';
const CLOSED = 'closed';
export const WIDE_ENOUGH_PX = 760;

interface Shown { docked: boolean; peek: boolean; wide: boolean }
let shown: Shown = { docked: localStorage.getItem(KEPT) !== CLOSED, peek: false, wide: false };
const listeners = new Set<() => void>();
const set = (next: Shown) => { shown = next; localStorage.setItem(KEPT, next.docked ? '' : CLOSED); listeners.forEach((fn) => fn()); };
const pointedAtPanel = (e: Event) => {
  const detail: unknown = (e as CustomEvent<unknown>).detail;
  const id = detail && typeof detail === 'object' && 'id' in detail && typeof detail.id === 'string' ? detail.id : '';
  if (id.startsWith(CONTEXT_MARK)) set({ ...shown, docked: true, peek: true });
};
function subscribe(fn: () => void) {
  if (!listeners.size) window.addEventListener(POINTED, pointedAtPanel);
  listeners.add(fn);
  return () => { listeners.delete(fn); if (!listeners.size) window.removeEventListener(POINTED, pointedAtPanel); };
}

export function useContextShown(): Shown & { open: boolean; toggle: () => void; closePeek: () => void } {
  const now = useSyncExternalStore(subscribe, () => shown);
  return {
    ...now,
    open: now.wide ? now.docked : now.peek,
    toggle: () => set(now.wide ? { ...now, docked: !now.docked, peek: false } : { ...now, peek: !now.peek }),
    closePeek: () => set({ ...now, peek: false }),
  };
}

export function useWidthOf(element: HTMLElement | null): void {
  useEffect(() => {
    if (!element) return undefined;
    const seen = new ResizeObserver(([entry]) => {
      const wide = (entry?.contentRect.width ?? 0) >= WIDE_ENOUGH_PX;
      if (wide !== shown.wide) set({ ...shown, wide });
    });
    seen.observe(element);
    return () => seen.disconnect();
  }, [element]);
}
