import { useSyncExternalStore } from 'react';

const KEY = 'duckdock.across';
export const ACROSS_VIEWS = ['mine', 'state'] as const;
export type AcrossView = (typeof ACROSS_VIEWS)[number];
export const isAcrossView = (view: string): view is AcrossView => ACROSS_VIEWS.some((one) => one === view);

let across = new Set((localStorage.getItem(KEY) ?? '').split(',').filter(isAcrossView));
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function setAcross(view: AcrossView, on: boolean): void {
  const next = new Set(across);
  if (on) next.add(view); else next.delete(view);
  across = next;
  localStorage.setItem(KEY, [...next].join(','));
  for (const listener of listeners) listener();
}

export const useAcross = (view: AcrossView): boolean => useSyncExternalStore(subscribe, () => across.has(view));
