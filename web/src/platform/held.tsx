import { useSyncExternalStore } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useT } from './i18n';

export const HOLD_MS = 5000;
const MS_IN_SECOND = 1000;

interface Held { label: string; until: number; run: () => Promise<unknown>; done: (result: Promise<unknown>) => void }
let held: Held | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const watchers = new Set<() => void>();
const changed = () => { for (const watch of watchers) watch(); };
const watch = (onChange: () => void) => { watchers.add(onChange); return () => { watchers.delete(onChange); }; };

function settle(send: boolean) {
  const one = held;
  if (!one) return;
  clearTimeout(timer);
  held = null;
  one.done(send ? one.run() : Promise.resolve());
  changed();
}

export function hold(label: string, run: () => Promise<unknown>): Promise<unknown> {
  settle(true);
  return new Promise((resolve) => {
    held = { label, until: Date.now() + HOLD_MS, run, done: resolve };
    timer = setTimeout(() => settle(true), HOLD_MS);
    changed();
  });
}

export function useSending(busy: boolean): boolean {
  const holding = useSyncExternalStore(watch, () => held !== null);
  return busy && !holding;
}

export function HeldAction() {
  const t = useT();
  const one = useSyncExternalStore(watch, () => held);
  if (!one) return null;
  return (
    <div className="held-note" role="status">
      <span className="held-text">{t.common.heldFor(one.label, Math.round(HOLD_MS / MS_IN_SECOND))}</span>
      <Button size="sm" label={t.common.undo} onClick={() => settle(false)} />
      <Button size="sm" variant="ghost" label={t.common.sendNow} onClick={() => settle(true)} />
      <span key={one.until} className="held-left" style={{ animationDuration: `${HOLD_MS}ms` }} aria-hidden="true" />
    </div>
  );
}
