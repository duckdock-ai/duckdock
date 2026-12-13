import { useEffect, useRef, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';

export interface Pickable { id: string; title: string; note: string; from: string }
export interface PickerWords { add: string; done: string; search: string; nothing: string; none: string; missing: string; remove: (title: string) => string }
interface ChipPickerProps {
  items: Pickable[];
  value: string[];
  onChange: (ids: string[]) => void;
  onOpen: () => void;
  words: PickerWords;
  label: string;
  hint?: string;
  isLabelHidden?: boolean;
}

export function parseList(raw: string | string[] | undefined): string[] {
  if (Array.isArray(raw)) return raw;
  try { const list = JSON.parse(raw || '[]'); return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : []; } catch { return []; }
}

export function ChipPicker({ items, value, onChange, onOpen, words, label, hint, isLabelHidden = false }: ChipPickerProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const adder = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    list.current?.scrollIntoView({ block: 'nearest' });
    const away = (e: Event) => { if (!list.current?.contains(e.target as Node) && !adder.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('focusin', away, true);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('focusin', away, true); };
  }, [open]);
  const asked = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = items.filter((item) => asked.every((w) => `${item.title} ${item.note} ${item.from}`.toLowerCase().includes(w)));
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((n) => n !== id) : [...value, id]);
  return (
    <div className="skill-field" ref={box}>
      {!isLabelHidden && <Text type="supporting" weight="medium">{label}</Text>}
      <div className="skill-chips">
        {value.map((id) => {
          const known = items.find((item) => item.id === id);
          const title = known?.title ?? id;
          return (
            <span key={id} className={`skill-chip${known || !items.length ? '' : ' missing'}`} title={known ? known.note : words.missing}>
              <span className="skill-chip-title">{title}</span>
              <button type="button" onClick={() => toggle(id)} aria-label={words.remove(title)}>×</button>
            </span>
          );
        })}
        <button type="button" className="skill-add" ref={adder} onClick={() => { if (!open) onOpen(); setOpen(!open); }} aria-expanded={open} title={isLabelHidden ? hint : undefined}>+ {words.add}</button>
      </div>
      {hint && !isLabelHidden && <Text type="supporting" color="secondary">{hint}</Text>}
      {open && (
        <div className="skill-list" role="listbox" aria-label={label} ref={list}>
          <div className="skill-search">
          <input className="tree-search" type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={words.search} aria-label={words.search} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }} />
            <button type="button" className="skill-done" onClick={() => setOpen(false)}>{words.done}</button>
          </div>
          <div className="skill-options">
            {!found.length && <Text type="supporting" color="secondary">{items.length ? words.nothing : words.none}</Text>}
            {found.map((item) => (
              <button type="button" key={item.id} role="option" aria-selected={value.includes(item.id)} className={value.includes(item.id) ? 'on' : ''} onClick={() => toggle(item.id)}>
                <span className="skill-check" aria-hidden="true">{value.includes(item.id) ? '✓' : ''}</span>
                <span className="skill-text">
                  <span className="skill-name"><b>{item.title}</b><span className="skill-origin">{item.from}</span></span>
                  {item.note && <small>{item.note}</small>}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
