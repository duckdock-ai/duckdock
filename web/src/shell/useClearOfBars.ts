import { useLayoutEffect, useRef, type RefObject } from 'react';
import { ACTION_BAR } from '../platform/actionBar';
import { clearOfBars, type Box } from './toastPlace';

const TOAST_GAP = 8;
const boxOf = (el: Element): Box => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };

export function useClearOfBars<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    el.style.bottom = '';
    const base = Number.parseFloat(getComputedStyle(el).bottom);
    if (Number.isNaN(base)) return undefined;
    const place = () => {
      const holder = el.offsetParent;
      const bottom = holder ? holder.getBoundingClientRect().bottom : window.innerHeight;
      const r = el.getBoundingClientRect();
      const bars = [...document.querySelectorAll(`[${ACTION_BAR}]`)].map(boxOf).filter((bar) => bar.bottom > bar.top);
      el.style.bottom = `${clearOfBars({ bottom }, { left: r.left, right: r.right, height: r.height }, base, bars, TOAST_GAP)}px`;
    };
    place();
    const bars = new MutationObserver(place);
    bars.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    return () => { bars.disconnect(); window.removeEventListener('resize', place); document.removeEventListener('scroll', place, true); };
  }, []);
  return ref;
}
