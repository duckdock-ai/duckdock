import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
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
    <div className="transfer leftovers">
      <Text type="label">{words.title}</Text>
      <Text type="supporting" color="secondary">{words.hint}</Text>
      {left.map((item) => (
        <div key={item.id} className="person">
          <span className="person-name">
            <b>{words.kinds[item.kind]}</b>
            <small className="leftover-path">{item.folder || item.name}</small>
            <small>{[sized(item.bytes, words.units), new Date(item.changed).toLocaleDateString(t.time.locale)].join(' · ')}</small>
          </span>
          <Button size="sm" variant="ghost" label={t.common.delete} onClick={() => { void remove(item); }} />
        </div>
      ))}
    </div>
  );
}
