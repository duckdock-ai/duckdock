import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { command, type TrashItem } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';
import { SettingGroup, SettingRow } from '../platform/SettingRows';

export function Trash({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const words = t.trash;
  const [items, setItems] = useState<TrashItem[] | null>(null);
  const load = useCallback(() => { command<TrashItem[]>('trash.list').then(setItems).catch((e: Error) => notify(e.message)); }, [notify]);
  useEffect(load, [load]);
  const restore = (item: TrashItem) => { command('change.undo', { id: item.id }).then(() => { notify(words.restored(item.label)); load(); }).catch((e: Error) => notify(e.message)); };
  const forget = async (ids: number[], text: string) => {
    if (!await ask(text, words.forget)) return;
    command('trash.empty', { ids }).then(load).catch((e: Error) => notify(e.message));
  };
  if (!items) return null;
  if (!items.length) return <Text color="secondary">{words.empty}</Text>;
  return (
    <>
      <div className="trash-bar">
        <Text type="supporting" color="secondary">{words.count(items.length)}</Text>
        <Button size="sm" variant="secondary" label={words.emptyAll} onClick={() => { void forget(items.map((one) => one.id), words.confirmAll(items.length)); }} />
      </div>
      <SettingGroup>
        {items.map((item) => (
          <SettingRow key={item.id} label={item.label} hint={[words.deletedBy(item.by_name, new Date(item.created).toLocaleString(t.time.locale)), words.rows(item.rows)].filter(Boolean).join(' · ')}>
            <Button size="sm" variant="secondary" label={words.restore} onClick={() => restore(item)} />
            <Button size="sm" variant="ghost" label={words.forget} onClick={() => { void forget([item.id], words.confirmOne(item.label)); }} />
          </SettingRow>
        ))}
      </SettingGroup>
    </>
  );
}
