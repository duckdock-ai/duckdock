import { useCallback, useEffect, useState, type RefObject } from 'react';

const STEP_SHARE = 0.7;
const EDGE_PX = 2;
interface Edges { before: boolean; after: boolean }
const NONE: Edges = { before: false, after: false };

export function useStripScroll(strip: RefObject<HTMLElement | null>, watch: unknown) {
  const [edges, setEdges] = useState<Edges>(NONE);
  const measure = useCallback(() => {
    const el = strip.current;
    if (!el) return;
    const next = { before: el.scrollLeft > EDGE_PX, after: el.scrollLeft + el.clientWidth < el.scrollWidth - EDGE_PX };
    setEdges((now) => (now.before === next.before && now.after === next.after ? now : next));
  }, [strip]);
  useEffect(() => {
    const el = strip.current;
    if (!el) return undefined;
    const sized = new ResizeObserver(measure);
    const turn = (e: WheelEvent) => { if (e.deltaX === 0 && e.deltaY !== 0 && el.scrollWidth > el.clientWidth) { el.scrollLeft += e.deltaY; e.preventDefault(); } };
    sized.observe(el);
    el.addEventListener('scroll', measure, { passive: true });
    el.addEventListener('wheel', turn, { passive: false });
    return () => { sized.disconnect(); el.removeEventListener('scroll', measure); el.removeEventListener('wheel', turn); };
  }, [strip, measure, watch]);
  const move = (direction: 1 | -1) => { const el = strip.current; if (el) el.scrollBy({ left: direction * el.clientWidth * STEP_SHARE, behavior: 'smooth' }); };
  return { ...edges, overflows: edges.before || edges.after, back: () => move(-1), forth: () => move(1) };
}
