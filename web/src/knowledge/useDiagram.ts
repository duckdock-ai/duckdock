import { useMemo, useState } from 'react';
import { parseDiagram, type Diagram, type DiagramOp } from '../../../server/src/knowledge/diagram.shared';
import { api } from '../platform/api';
import { arrange, framesOf, type Frame, type Places } from './diagramLayout';

export interface DiagramPage { id: string; body: string; layout: string }
export interface Drawn { diagram: Diagram; places: Places; frames: Map<string, Frame> }
export type Edit = (ops: DiagramOp[], next?: Places) => Promise<void>;
interface Was { body: string; layout: string }
interface Sent { body?: string; before?: string }

export const NO_PLACES = '{}';
const MAX_STEPS_BACK = 100;

export function storedPlaces(layout: string): Places {
  const places: Places = {};
  let read: unknown;
  try { read = JSON.parse(layout || NO_PLACES); } catch { return places; }
  if (!read || typeof read !== 'object') return places;
  for (const [id, at] of Object.entries(read)) {
    if (at && typeof at === 'object' && 'x' in at && 'y' in at && typeof at.x === 'number' && typeof at.y === 'number') places[id] = { x: at.x, y: at.y, ...('w' in at && 'h' in at && typeof at.w === 'number' && typeof at.h === 'number' ? { w: at.w, h: at.h } : {}) };
  }
  return places;
}

export function useDiagram(page: DiagramPage, onChanged: (() => Promise<unknown>) | undefined, notify: (m: string) => void) {
  const diagram = useMemo(() => parseDiagram(page.body), [page.body]);
  const [moved, setMoved] = useState<{ from: string; places: Places }>({ from: page.layout, places: {} });
  const [steps, setSteps] = useState<{ past: Was[]; ahead: Was[] }>({ past: [], ahead: [] });
  const places = useMemo(() => ({ ...arrange(diagram), ...storedPlaces(page.layout), ...(moved.from === page.layout ? moved.places : {}) }), [diagram, page.layout, moved]);
  const drawn = useMemo((): Drawn => ({ diagram, places, frames: framesOf(diagram, places) }), [diagram, places]);
  const [own, setOwn] = useState<{ bodies: string[]; sending: number }>({ bodies: [page.body], sending: 0 });
  if (!own.sending && !own.bodies.includes(page.body)) { setOwn({ bodies: [page.body], sending: 0 }); setSteps({ past: [], ahead: [] }); }
  const now = (): Was => ({ body: page.body, layout: page.layout });
  const send = async (work: () => Promise<Sent>): Promise<Sent | null> => {
    setOwn((o) => ({ ...o, sending: o.sending + 1 }));
    let sent: Sent | null = null;
    try { sent = await work(); await onChanged?.(); } catch (e) { notify(e instanceof Error ? e.message : String(e)); }
    setOwn((o) => ({ bodies: sent?.body === undefined ? o.bodies : [page.body, sent.body], sending: o.sending - 1 }));
    return sent;
  };
  const kept = async (work: () => Promise<Sent>) => {
    const was = now();
    const sent = await send(work);
    if (!sent) return;
    const untouched = sent.before === undefined || sent.before === was.body;
    setSteps((s) => (untouched ? { past: [...s.past, was].slice(-MAX_STEPS_BACK), ahead: [] } : { past: [], ahead: [] }));
  };
  const keep = (next: Places) => setMoved((m) => ({ from: page.layout, places: { ...(m.from === page.layout ? m.places : {}), ...next } }));
  const forget = () => setMoved({ from: page.layout, places: {} });
  const put = async (body: object): Promise<Sent> => { await api(`/memory/${page.id}/layout`, 'PUT', body); return {}; };
  const edit: Edit = (ops, next) => {
    if (next) keep(next);
    return kept(async () => { const sent = await api<Sent>(`/memory/${page.id}/diagram`, 'POST', { ops }); if (next) await put({ places: next }); return sent; });
  };
  const move = (next: Places) => { keep(next); return kept(() => put({ places: next })); };
  const tidy = () => { forget(); return kept(() => put({ reset: true })); };
  const step = async (back: boolean) => {
    const target = (back ? steps.past : steps.ahead).at(-1);
    if (!target) return;
    const was = now();
    forget();
    const sent = await send(async () => ({ body: (await api<Sent>(`/memory/${page.id}/diagram/restore`, 'POST', { seen: page.body, body: target.body, places: storedPlaces(target.layout) })).body }));
    if (!sent) { setSteps({ past: [], ahead: [] }); await send(() => Promise.resolve({})); return; }
    setSteps((s) => (back ? { past: s.past.slice(0, -1), ahead: [...s.ahead, was] } : { past: [...s.past, was], ahead: s.ahead.slice(0, -1) }));
  };
  return { drawn, edit, move, tidy, undo: steps.past.length ? () => step(true) : undefined, redo: steps.ahead.length ? () => step(false) : undefined };
}
