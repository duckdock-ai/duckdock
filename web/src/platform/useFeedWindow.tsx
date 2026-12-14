import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { FEED_PAGE, feedGrown, feedStart } from './feedWindow';

function scrollerOf(element: Element | null): HTMLElement | null {
  for (let at = element?.parentElement ?? null; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at);
    if (overflowY === 'auto' || overflowY === 'scroll') return at;
  }
  return null;
}

export function useFeedWindow<T>(items: T[], sentTo = -1): { shown: T[]; top: ReactNode } {
  const [count, setCount] = useState(FEED_PAGE);
  const edge = useRef<HTMLDivElement>(null);
  const before = useRef<{ scroller: HTMLElement; height: number; top: number } | null>(null);
  const start = feedStart(items.length, count, sentTo);
  useLayoutEffect(() => {
    const was = before.current;
    if (!was) return;
    before.current = null;
    was.scroller.scrollTop = was.top + was.scroller.scrollHeight - was.height;
  }, [start]);
  useEffect(() => {
    const element = edge.current;
    if (!element || start === 0) return undefined;
    const watcher = new IntersectionObserver((seen) => {
      if (!seen.some((one) => one.isIntersecting)) return;
      const scroller = scrollerOf(element);
      if (scroller) before.current = { scroller, height: scroller.scrollHeight, top: scroller.scrollTop };
      setCount((shown) => feedGrown(Math.max(shown, items.length - start), items.length));
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, [start, items.length]);
  return { shown: items.slice(start), top: start > 0 ? <div ref={edge} className="feed-edge" aria-hidden /> : null };
}
