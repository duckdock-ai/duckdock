import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { useT } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';

export const ROW_STATES = { ok: 'success', failed: 'error', unchecked: 'warning', off: 'neutral' } as const;
export type RowState = keyof typeof ROW_STATES;

export interface RowSpec { key: string; icon?: string | undefined; image?: string | undefined; name: string; sub: string; state?: { kind: RowState; label: string }; note?: string; action: { label: string; run: () => void } }

export function ConnRow({ row }: { row: RowSpec }) {
  return (
    <div className={`conn-row${row.state?.kind === 'failed' ? ' failed' : ''}`}>
      <span className="conn-tile">{row.image ? <img className="conn-image" src={row.image} alt="" /> : <ServiceIcon icon={row.icon} name={row.name} />}</span>
      <span className="conn-row-text">
        <Text weight="medium" maxLines={1}>{row.name}</Text>
        <Text color="secondary" maxLines={2}>{row.sub}</Text>
        {row.state && <span className="conn-row-state"><StatusDot variant={ROW_STATES[row.state.kind]} label={row.state.label} /><Text type="supporting" color="secondary">{row.state.label}</Text></span>}
        {row.note && <Text type="supporting" color="secondary" maxLines={2} wordBreak="break-word">{row.note}</Text>}
      </span>
      <Button size="sm" variant="secondary" label={row.action.label} onClick={row.action.run} />
    </div>
  );
}

export function ConnSection({ title, rows, cap, empty, extra }: { title: string; rows: RowSpec[]; cap?: number; empty?: string; extra?: ReactNode }) {
  const t = useT();
  const [all, setAll] = useState(false);
  if (!rows.length && !empty) return null;
  const shown = cap && !all ? rows.slice(0, cap) : rows;
  return (
    <section className="conn-section">
      <div className="conn-section-head">
        <Text weight="semibold">{title}</Text>
        {cap && rows.length > cap && <button type="button" className="conn-more" onClick={() => setAll(!all)}>{all ? t.services.showLess : t.services.seeAll(rows.length)}</button>}
      </div>
      <div className="conn-panel">
        {shown.length ? shown.map((row) => <ConnRow key={row.key} row={row} />) : <Text type="supporting" color="secondary">{empty}</Text>}
        {extra}
      </div>
    </section>
  );
}

export function ConnSearch({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName));
      if (e.key === '/' && !typing) { e.preventDefault(); field.current?.focus(); }
    };
    window.addEventListener('keydown', focus);
    return () => window.removeEventListener('keydown', focus);
  }, []);
  return (
    <label className="conn-search">
      <input ref={field} type="search" value={value} placeholder={label} aria-label={label} onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onChange(''); }} />
      {!value && <kbd aria-hidden="true">/</kbd>}
    </label>
  );
}
