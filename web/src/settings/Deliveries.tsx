import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { command, type DeliveryRow, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { SettingGroup, SettingRow } from '../platform/SettingRows';

const SHOWN_FIRST = 5;
const SHOWN_ALL = 100;
const FIRST_LINE_CHARS = 80;

function stateLine(row: DeliveryRow, t: Dict): string {
  const words = t.notify.deliveries;
  if (row.status === 'sent') return words.sent;
  if (row.status === 'sending') return words.sending;
  if (row.status === 'failed') return words.failed(row.last_error ?? '');
  return words.retrying(new Date(row.next_at ?? Date.now()).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' }));
}

export function Deliveries({ state, notify }: { state: State; notify: (m: string) => void }) {
  const t = useT();
  const words = t.notify.deliveries;
  const [rows, setRows] = useState<DeliveryRow[]>([]);
  const [all, setAll] = useState(false);
  const load = useCallback(() => { command<DeliveryRow[]>('delivery.list', { limit: all ? SHOWN_ALL : SHOWN_FIRST }).then(setRows).catch((e: Error) => notify(e.message)); }, [all, notify]);
  useEffect(load, [load, state]);
  const retry = (id: number) => { command('delivery.retry', { id }).then(load).catch((e: Error) => notify(e.message)); };
  return (
    <SettingGroup mark="deliveries" title={words.title}>
      {!rows.length && <Text type="supporting" color="secondary">{words.empty}</Text>}
      {rows.map((row) => (
        <SettingRow key={row.id} label={row.text.split('\n')[0]?.slice(0, FIRST_LINE_CHARS) ?? ''} hint={`${stateLine(row, t)} · ${new Date(row.created).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`}>
          {row.status === 'failed' && <Button size="sm" variant="secondary" label={words.again} onClick={() => retry(row.id)} />}
        </SettingRow>
      ))}
      {!all && rows.length >= SHOWN_FIRST && <div className="set-free row end"><Button size="sm" variant="ghost" label={words.all} onClick={() => setAll(true)} /></div>}
    </SettingGroup>
  );
}
