import { Fragment, useState, type ReactNode } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { useT } from './i18n';
import { NavIcon, type IconName } from './icons';

export interface Choice { value: string; label: string; hint?: string; icon?: IconName; mark?: ReactNode; body?: ReactNode; group?: string }
const SEARCH_FROM = 7;

export function PickList({ options, value, onPick, label }: { options: Choice[]; value: string; onPick: (value: string) => void; label: string }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = options.filter((o) => words.every((w) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(w)));
  return (
    <div className="pick-list">
      {options.length >= SEARCH_FROM && <input className="tree-search" type="search" autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t.common.search} aria-label={t.common.search} />}
      <div className="pick-options" role="listbox" aria-label={label}>
        {!found.length && <Text type="supporting" color="secondary">{t.common.nothingFound}</Text>}
        {found.map((o, i) => (
          <Fragment key={o.value}>
            {o.group && o.group !== found[i - 1]?.group && <span className="pick-group">{o.group}</span>}
            <button type="button" role="option" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} onClick={() => onPick(o.value)}>
              {o.mark ?? (o.icon && <NavIcon name={o.icon} />)}
              <span className="pick-text"><span>{o.label}</span>{o.hint && <small>{o.hint}</small>}{o.body}</span>
              <span className="pick-check" aria-hidden="true">{o.value === value ? '✓' : ''}</span>
            </button>
          </Fragment>
        ))}
      </div>
    </div>
  );
}

const PICK_WIDTH = 640;
interface FieldProps { label: string; hint?: string; value: string; options: Choice[]; onPick: (value: string) => void; placeholder: string; disabled?: boolean; adds?: boolean }
export function PickField({ label, hint, value, options, onPick, placeholder, disabled = false, adds = false }: FieldProps) {
  const [open, setOpen] = useState(false);
  const now = options.find((o) => o.value === value);
  return (
    <>
      <button type="button" className={`pick-field${adds ? ' adds' : ''}`} aria-haspopup="dialog" aria-label={label} disabled={disabled} onClick={() => setOpen(true)}>
        {now?.mark ?? (now?.icon && <NavIcon name={now.icon} />)}
        <span className={now ? '' : 'dim'}>{now?.label ?? placeholder}</span>
        {!adds && <NavIcon name="down" />}
      </button>
      {open && (
        <Dialog isOpen onOpenChange={(next) => !next && setOpen(false)} purpose="form" width={PICK_WIDTH} maxHeight="80dvh" padding={4}>
          <DialogHeader title={label} subtitle={hint} onOpenChange={() => setOpen(false)} />
          <div className="form-body"><PickList label={label} options={options} value={value} onPick={(v) => { onPick(v); setOpen(false); }} /></div>
        </Dialog>
      )}
    </>
  );
}
