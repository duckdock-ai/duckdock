import { useCallback, useMemo, useRef, useState } from 'react';

export function pickRange(order: string[], picked: string[], anchor: string | null, id: string, on: boolean): string[] {
  const from = anchor ? order.indexOf(anchor) : -1;
  const to = order.indexOf(id);
  const span = from < 0 || to < 0 ? [id] : order.slice(Math.min(from, to), Math.max(from, to) + 1);
  return on ? [...picked, ...span.filter((x) => !picked.includes(x))] : picked.filter((x) => !span.includes(x));
}

export interface Picks { ids: string[]; set: (ids: string[]) => void; toggle: (order: string[], id: string, on: boolean, range: boolean) => void }

export function usePicks(): Picks {
  const [ids, setIds] = useState<string[]>([]);
  const anchor = useRef<string | null>(null);
  const set = useCallback((next: string[]) => { anchor.current = null; setIds(next); }, []);
  const toggle = useCallback((order: string[], id: string, on: boolean, range: boolean) => {
    const from = range ? anchor.current : null;
    anchor.current = id;
    setIds((now) => pickRange(order, now, from, id, on));
  }, []);
  return useMemo(() => ({ ids, set, toggle }), [ids, set, toggle]);
}

export const groupPick = (picked: string[], own: string[]): boolean | 'indeterminate' => (own.length > 0 && own.every((id) => picked.includes(id)) ? true : own.some((id) => picked.includes(id)) ? 'indeterminate' : false);
export const withGroup = (picked: string[], own: string[], on: boolean): string[] => (on ? [...picked, ...own.filter((id) => !picked.includes(id))] : picked.filter((id) => !own.includes(id)));
