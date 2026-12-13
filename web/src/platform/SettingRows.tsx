import type { ReactNode } from 'react';
import { Text } from '@astryxdesign/core/Text';

export function SettingGroup({ title, hint, children }: { title?: string; hint?: string; children: ReactNode }) {
  return (
    <section className="set-group-panel">
      {title && <header><Text weight="semibold">{title}</Text>{hint && <Text type="supporting" color="secondary">{hint}</Text>}</header>}
      <div className="pref-rows">{children}</div>
    </section>
  );
}

export function SettingRow({ label, hint, wide, children }: { label: string; hint?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={`pref-row${wide ? ' wide' : ''}`}>
      <div className="pref-row-text"><Text weight="medium">{label}</Text>{hint && <Text type="supporting" color="secondary">{hint}</Text>}</div>
      <div className="pref-row-control">{children}</div>
    </div>
  );
}

export function SubTabs<Id extends string>({ tabs, value, onChange, label }: { tabs: { id: Id; label: string }[]; value: Id; onChange: (id: Id) => void; label: string }) {
  return (
    <nav className="set-subtabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={tab.id === value} className={tab.id === value ? 'on' : ''} onClick={() => onChange(tab.id)}>{tab.label}</button>)}
    </nav>
  );
}

export function SaveBar({ dirty, canSave, label, saveLabel, onSave }: { dirty: boolean; canSave: boolean; label: string; saveLabel: string; onSave: () => void }) {
  if (!dirty) return null;
  return (
    <div className="set-savebar" role="status">
      <Text weight="medium">{label}</Text>
      <button type="button" className="set-save" disabled={!canSave} onClick={onSave}>{saveLabel}</button>
    </div>
  );
}
