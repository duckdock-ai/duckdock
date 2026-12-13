import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ChipPicker, parseList } from '../platform/ChipPicker';
import type { State } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { PagePicker } from '../platform/PagePicker';
import { SkillPicker } from '../platform/SkillPicker';
import type { ManyKind } from './paramKinds';

const stored = (items: string[]) => (items.length ? JSON.stringify(items) : '');

function TextRows({ label, items, onChange }: { label: string; items: string[]; onChange: (items: string[]) => void }) {
  const t = useT();
  const words = t.flow.params;
  const [value, setRows] = useState(items);
  const keep = (rows: string[]) => { setRows(rows); onChange(rows.map((one) => one.trim()).filter(Boolean)); };
  const put = (at: number, text: string) => keep(value.map((one, i) => (i === at ? text : one)));
  return (
    <div className="text-rows">
      {value.map((one, at) => (
        <span key={at} className="text-row">
          <TextInput label={words.rowLabel(label, at + 1)} isLabelHidden value={one} onChange={(text) => put(at, text)} />
          <button type="button" className="icon-btn" aria-label={words.removeRow(at + 1)} title={words.removeRow(at + 1)} onClick={() => keep(value.filter((_, i) => i !== at))}><NavIcon name="close" /></button>
        </span>
      ))}
      <span className="text-rows-add"><Button size="sm" variant="secondary" icon={<NavIcon name="plus" />} label={words.addRow} onClick={() => setRows([...value, ''])} /></span>
    </div>
  );
}

function TaskChips({ label, value, onChange, state, projectId }: { label: string; value: string[]; onChange: (ids: string[]) => void; state: State; projectId: string | undefined }) {
  const t = useT();
  const items = state.tasks.filter((x) => !x.archived && (!projectId || x.project_id === projectId)).map((x) => ({ id: x.id, title: x.title, note: t.status[x.status]?.title ?? x.status, from: '' }));
  return <ChipPicker items={items} value={value} onChange={onChange} onOpen={() => undefined} words={t.flow.params.tasks} label={label} isLabelHidden />;
}

interface Props { kind: ManyKind; label: string; value: string; onChange: (value: string) => void; projectId: string | undefined; state: State }

export function ManyControl({ kind, label, value, onChange, projectId, state }: Props) {
  const items = parseList(value);
  const change = (next: string[]) => onChange(stored(next));
  if (kind === 'skills') return <SkillPicker label={label} isLabelHidden value={items} onChange={change} />;
  if (kind === 'tasks') return <TaskChips label={label} value={items} onChange={change} state={state} projectId={projectId} />;
  if (kind === 'pages' && projectId) return <PagePicker projectId={projectId} value={items} onChange={change} isLabelHidden />;
  return <TextRows label={label} items={items} onChange={change} />;
}
