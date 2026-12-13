import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { Point, State } from '../platform/api';
import { serviceSpec } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { ServiceMark } from '../platform/ServiceIcon';
import { allItems, customItem, isItem, opens, rowsOf, type PickedStep, type PickItem, type PickRow, type PickView } from './stepPicks';

export type { PickedStep } from './stepPicks';
export interface PickerAsk { at: Point; title: string; context?: string; onPick: (step: PickedStep) => void }

type Motion = 'in' | 'out';
interface Stack { views: PickView[]; motion: Motion }
const ROOT: PickView = { type: 'root' };
const SUGGESTED = ['command', 'request'];

function ItemFace({ item }: { item: PickItem }) {
  const service = item.type === 'connection' || item.type === 'action' || item.type === 'custom';
  if (service) return <span className="creator-icon of-service">{item.icon ? <ServiceMark icon={item.icon} name={item.label} /> : <NavIcon name="customize" />}</span>;
  return <span className="creator-icon"><NavIcon name={item.icon} /></span>;
}

function Row({ item, active, onPick, onHover }: { item: PickItem; active: boolean; onPick: () => void; onHover: () => void }) {
  return (
    <button type="button" role="option" aria-selected={active} data-key={item.key} className={`creator-item${active ? ' active' : ''}${item.type === 'custom' ? ' custom' : ''}`} onPointerMove={onHover} onClick={onPick}>
      <ItemFace item={item} />
      <span className="creator-text"><b>{item.label}</b>{item.hint && <small>{item.hint}</small>}</span>
      {opens(item) && <span className="creator-arrow" aria-hidden="true"><NavIcon name="next" /></span>}
    </button>
  );
}

interface Head { title: string; search: string; icon?: string | undefined }
function viewHead(t: Dict, view: PickView, ask: PickerAsk, state: State): Head {
  if (view.type === 'section') return { title: t.canvas.sections[view.id].label, search: t.canvas.searchIn(t.canvas.sections[view.id].label) };
  if (view.type === 'connection') {
    const connection = state.service_connections.find((one) => one.id === view.id);
    const spec = serviceSpec(connection?.service);
    return { title: connection?.name ?? '', search: t.canvas.searchActions(spec?.name ?? connection?.name ?? ''), icon: spec?.icon };
  }
  return { title: ask.title, search: t.canvas.searchSteps };
}

function NoResults({ query, suggestions, active, onPick, onHover }: { query: string; suggestions: PickItem[]; active: string | undefined; onPick: (item: PickItem) => void; onHover: (key: string) => void }) {
  const t = useT();
  return (
    <div className="creator-empty">
      <b>{t.canvas.noSteps(query)}</b>
      <span>{t.canvas.noStepsHint}</span>
      {suggestions.map((item) => <Row key={item.key} item={item} active={active === item.key} onPick={() => onPick(item)} onHover={() => onHover(item.key)} />)}
    </div>
  );
}

function useStack() {
  const [stack, setStack] = useState<Stack>({ views: [ROOT], motion: 'in' });
  const [query, setQuery] = useState('');
  const view = stack.views.at(-1) ?? ROOT;
  const push = (next: PickView) => { setStack((s) => ({ views: [...s.views, next], motion: 'in' })); setQuery(''); };
  const pop = () => { setStack((s) => (s.views.length > 1 ? { views: s.views.slice(0, -1), motion: 'out' } : s)); setQuery(''); };
  return { view, depth: stack.views.length, motion: stack.motion, push, pop, query, setQuery };
}

function useOutside(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  useEffect(() => {
    const outside = (e: Event) => { if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) onClose(); };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  }, [ref, onClose]);
}

export function StepPicker({ ask, state, onClose }: { ask: PickerAsk; state: State; onClose: () => void }) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const nav = useStack();
  const { view, query } = nav;
  const connections = state.service_connections;
  const rows = useMemo(() => rowsOf(t, view, connections, query), [t, view, connections, query]);
  const connection = view.type === 'connection' ? connections.find((one) => one.id === view.id) : undefined;
  const custom = useMemo(() => (connection ? [customItem(t, connection)] : []), [t, connection]);
  const suggestions = useMemo(() => (rows.length || view.type === 'connection' ? [] : allItems(t, connections).filter((item) => item.type === 'step' && SUGGESTED.includes(item.kind))), [t, rows.length, view.type, connections]);
  const items = useMemo(() => [...rows.filter(isItem), ...custom, ...suggestions], [rows, custom, suggestions]);
  const [activeKey, setActiveKey] = useState<string | undefined>(undefined);
  const active = items.some((item) => item.key === activeKey) ? activeKey : items[0]?.key;
  useOutside(ref, onClose);
  useEffect(() => { ref.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(active ?? '')}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const choose = (item: PickItem) => {
    if (item.type === 'section') { nav.push({ type: 'section', id: item.id }); return; }
    if (item.type === 'connection') {
      if (item.actions > 0) nav.push({ type: 'connection', id: item.connection.id });
      else { ask.onPick(pickedOf(customItem(t, item.connection))); onClose(); }
      return;
    }
    ask.onPick(pickedOf(item));
    onClose();
  };
  const move = (by: number) => {
    const at = items.findIndex((item) => item.key === active);
    const next = items[(at + by + items.length) % items.length];
    if (next) setActiveKey(next.key);
  };
  const onKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    const current = items.find((item) => item.key === active);
    const caretAtStart = e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); move(e.key === 'ArrowDown' ? 1 : -1); }
    else if (e.key === 'Enter' && current) { e.preventDefault(); choose(current); }
    else if (e.key === 'ArrowRight' && current && opens(current) && e.currentTarget.selectionStart === query.length) { e.preventDefault(); choose(current); }
    else if (e.key === 'ArrowLeft' && caretAtStart && nav.depth > 1) { e.preventDefault(); nav.pop(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); }
    else return;
    e.stopPropagation();
  };
  const head = viewHead(t, view, ask, state);
  const rowOf = (row: PickRow) => (isItem(row) ? <Row key={row.key} item={row} active={row.key === active} onPick={() => choose(row)} onHover={() => setActiveKey(row.key)} /> : <span key={row.key} className="creator-label">{row.label}</span>);
  return (
    <aside ref={ref} className="step-creator" role="dialog" aria-label={head.title}>
      <section key={`${nav.depth}:${JSON.stringify(view)}`} className={`creator-view ${nav.motion}`}>
        <header className={`creator-head${nav.depth > 1 ? ' sub' : ''}`}>
          <span className="creator-top">
            {nav.depth > 1 && <button type="button" className="icon-btn creator-back" aria-label={t.common.back} title={t.common.back} onClick={nav.pop}><NavIcon name="back" /></button>}
            {head.icon && <span className="creator-head-icon"><ServiceMark icon={head.icon} name={head.title} /></span>}
            <span className="creator-title">{head.title}</span>
            <button type="button" className="icon-btn creator-close" aria-label={t.common.close} title={t.common.close} onClick={onClose}><NavIcon name="close" /></button>
          </span>
          {nav.depth === 1 && ask.context && <span className="creator-context">{ask.context}</span>}
        </header>
        <span className="creator-search">
          <TextInput label={head.search} isLabelHidden startIcon="search" hasClear hasAutoFocus placeholder={head.search} value={query} onChange={nav.setQuery} onKeyDown={onKey} />
        </span>
        <div className="creator-list" role="listbox" aria-label={head.title}>
          {rows.map(rowOf)}
          {custom.length > 0 && <span className="creator-sep">{t.canvas.customRequestAsk}</span>}
          {custom.map(rowOf)}
          {!rows.length && view.type !== 'connection' && <NoResults query={query} suggestions={suggestions} active={active} onPick={choose} onHover={setActiveKey} />}
        </div>
      </section>
    </aside>
  );
}

function pickedOf(item: PickItem): PickedStep {
  if (item.type === 'step') return { kind: item.kind };
  if (item.type === 'action' || item.type === 'custom') return item.picked;
  return { kind: 'request' };
}
