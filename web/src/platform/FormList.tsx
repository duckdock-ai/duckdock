import { useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useT } from './i18n';

interface ListProps { title: string; hint: string; addLabel: string; children: ReactNode; blank: (done: () => void) => ReactNode }
export function FormList({ title, hint, addLabel, children, blank }: ListProps) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="transfer">
      <Text type="label">{title}</Text>
      <Text type="supporting" color="secondary">{hint}</Text>
      {children}
      {adding ? blank(() => setAdding(false)) : <div><Button size="sm" variant="secondary" label={addLabel} onClick={() => setAdding(true)} /></div>}
    </div>
  );
}

interface CardProps {
  name: string; onName: (name: string) => void; beside: ReactNode; children: ReactNode;
  stored: boolean; removeLabel: string; onRemove: () => void; onCancel: () => void; more?: ReactNode; canSave: boolean; onSave: () => void;
}
export function FormCard({ name, onName, beside, children, stored, removeLabel, onRemove, onCancel, more, canSave, onSave }: CardProps) {
  const t = useT();
  return (
    <div className="env-form">
      <div className="grid2">
        <TextInput label={t.common.name} value={name} onChange={onName} />
        {beside}
      </div>
      {children}
      <div className="row end">
        <Button size="sm" variant="ghost" label={stored ? removeLabel : t.common.cancel} onClick={stored ? onRemove : onCancel} />
        {more}
        <Button size="sm" label={t.common.save} isDisabled={!canSave} onClick={onSave} />
      </div>
    </div>
  );
}

export function useDraft<T extends object>(from: T): [T, (fields: Partial<T>) => void] {
  const [draft, setDraft] = useState<T>(from);
  return [draft, (fields) => setDraft((now) => ({ ...now, ...fields }))];
}
