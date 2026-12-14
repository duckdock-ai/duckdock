import { useEffect, type RefObject } from 'react';

const LIVELY_AT_ONCE = 2;
const GAP = { leastMs: 1200, spreadMs: 2400 };
const MOMENT = 'data-moment';
const LIVELY = 'data-lively';
const STILL = '(prefers-reduced-motion: reduce)';

interface Mover { busy: boolean; seen: boolean; area: number; still: boolean }
const movers = new Map<Element, Mover>();
let observer: IntersectionObserver | undefined;
let waiting: ReturnType<typeof setTimeout> | undefined;
let moving: Element | null = null;
let last: Element | null = null;

const watched = () => document.visibilityState === 'visible' && document.hasFocus() && !matchMedia(STILL).matches;

export function livelyOf<T>(candidates: { item: T; busy: boolean; seen: boolean; area: number }[], room: number): T[] {
  return candidates.filter((c) => c.busy && c.seen).sort((a, b) => b.area - a.area).slice(0, room).map((c) => c.item);
}

export function momentOf<T>(candidates: { item: T; busy: boolean; seen: boolean; still: boolean }[], last: T | null, roll: number): T | null {
  const idle = candidates.filter((c) => !c.busy && c.seen && !c.still).map((c) => c.item);
  const fresh = idle.length > 1 ? idle.filter((item) => item !== last) : idle;
  return fresh[Math.floor(roll * fresh.length)] ?? null;
}

const candidates = () => [...movers].map(([item, m]) => ({ item, ...m }));

function relive() {
  const lively = new Set(watched() ? livelyOf(candidates(), LIVELY_AT_ONCE) : []);
  for (const el of movers.keys()) el.toggleAttribute(LIVELY, lively.has(el));
}

function finish(el: Element) {
  el.removeAttribute(MOMENT);
  if (moving === el) moving = null;
  plan();
}

function begin() {
  waiting = undefined;
  if (!watched()) return;
  const el = momentOf(candidates(), last, Math.random());
  if (!el) return;
  moving = el;
  last = el;
  el.setAttribute(MOMENT, '');
  void Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => finish(el));
}

function plan() {
  if (waiting || moving || !watched()) return;
  waiting = setTimeout(begin, GAP.leastMs + Math.random() * GAP.spreadMs);
}

function wake() {
  relive();
  plan();
}

function seen(entries: IntersectionObserverEntry[]) {
  for (const entry of entries) {
    const mover = movers.get(entry.target);
    if (!mover) continue;
    mover.seen = entry.isIntersecting;
    mover.area = entry.boundingClientRect.width * entry.boundingClientRect.height;
  }
  wake();
}

function watch() {
  if (observer) return observer;
  observer = new IntersectionObserver(seen);
  window.addEventListener('focus', wake);
  window.addEventListener('blur', wake);
  document.addEventListener('visibilitychange', wake);
  return observer;
}

function join(el: Element, still: boolean) {
  movers.set(el, { busy: false, seen: false, area: 0, still });
  watch().observe(el);
}

function leave(el: Element) {
  movers.delete(el);
  observer?.unobserve(el);
  if (last === el) last = null;
  if (moving === el) finish(el);
  else relive();
}

function setBusy(el: Element, busy: boolean) {
  const mover = movers.get(el);
  if (!mover || mover.busy === busy) return;
  mover.busy = busy;
  if (busy && moving === el) finish(el);
  wake();
}

export function useMoves(ref: RefObject<Element | null>, busy: boolean, still = false) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    join(el, still);
    return () => leave(el);
  }, [ref, still]);
  useEffect(() => {
    const el = ref.current;
    if (el) setBusy(el, busy);
  }, [ref, busy]);
}
