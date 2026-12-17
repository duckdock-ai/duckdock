import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { Text } from '@astryxdesign/core/Text';
import { useState } from 'react';
import type { SnoozedShown } from '../../../server/src/notify/snooze.shared';
import { useT } from '../platform/i18n';
import { useSnoozes, wake } from '../platform/snoozes';

const whenOf = (at: number, locale: string) => new Date(at).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function SnoozedList({ onOpen, notify }: { onOpen: (id: string) => void; notify: (m: string) => void }) {
  const t = useT();
  const { list } = useSnoozes();
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  const back = (one: SnoozedShown) => { void wake({ kind: one.kind, id: one.id, ...(one.wait ? { wait: one.wait } : {}) }).catch((e: unknown) => notify(e instanceof Error ? e.message : String(e))); };
  const sorted = [...list].sort((a, b) => a.until - b.until);
  return (
    <section className="mine-part snoozed" aria-label={t.snooze.listTitle}>
      <button type="button" className="snoozed-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Text weight="semibold">{t.snooze.listTitle}</Text>
        <Text color="secondary" hasTabularNumbers>{list.length}</Text>
        <span className="snoozed-next"><Text type="supporting" color="secondary">{t.snooze.nextBack(whenOf(sorted[0]?.until ?? 0, t.time.locale))}</Text></span>
        <span className={`snoozed-fold${open ? ' open' : ''}`} aria-hidden="true"><Icon icon="chevronDown" size="xsm" color="inherit" /></span>
      </button>
      {open && (
        <ul className="snoozed-list">
          {sorted.map((one) => (
            <li key={`${one.kind}:${one.item}`}>
              <span className="snoozed-kind"><Text type="supporting" color="secondary">{t.snooze.kinds[one.kind]}</Text></span>
              {one.kind === 'task'
                ? <button type="button" className="snoozed-title link" onClick={() => onOpen(one.id)}><Text maxLines={1}>{one.title}</Text></button>
                : <span className="snoozed-title"><Text maxLines={1}>{one.title}</Text></span>}
              <Text type="supporting" color="secondary" hasTabularNumbers>{t.snooze.backAt(whenOf(one.until, t.time.locale))}</Text>
              <Button size="sm" variant="ghost" label={t.snooze.bringBack} onClick={() => back(one)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
