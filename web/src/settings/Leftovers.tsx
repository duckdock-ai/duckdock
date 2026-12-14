import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { api } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';

interface Leftover { id: string; kind: 'history' | 'workspace'; name: string; folder: string; bytes: number; changed: number }
const STEP = 1024;

function sized(bytes: number, units: readonly string[]): string {
  let value = bytes;
  let unit = 0;
  while (value >= STEP && unit < units.length - 1) { value /= STEP; unit += 1; }
  return `${unit ? value.toFixed(1) : value} ${units[unit]}`;
}

export function Leftovers({ notify }: { notify: (m: string) => void }) {
  const t = useT();
  const words = t.leftovers;
  const [left, setLeft] = useState<Leftover[]>([]);
  const load = useCallback(() => { api<{ left: Leftover[] }>('/leftovers').then((r) => setLeft(r.left)).catch(() => setLeft([])); }, []);
  useEffect(load, [load]);
  if (!left.length) return null;
  const remove = async (item: Leftover) => {
    if (!await ask(words.confirm[item.kind](item.folder || item.name), t.common.delete)) return;
    api(`/leftovers/${encodeURIComponent(item.id)}`, 'DELETE').then(load).catch((e: Error) => notify(e.message));
  };
  return (
    <SettingGroup title={words.title} hint={words.hint}>
      {left.map((item) => (
        <SettingRow key={item.id} label={words.kinds[item.kind]} hint={[item.folder || item.name, sized(item.bytes, words.units), new Date(item.changed).toLocaleDateString(t.time.locale)].join(' · ')}>
          <Button size="sm" variant="ghost" label={t.common.delete} onClick={() => { void remove(item); }} />
        </SettingRow>
      ))}
    </SettingGroup>
  );
}
