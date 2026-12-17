import { Button } from '@astryxdesign/core/Button';
import { DateTimeInput, type ISODateTimeString } from '@astryxdesign/core/DateTimeInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { nextWake, snoozedNow, snoozeItem, type SnoozeKind, type SnoozedShown } from '../../../server/src/notify/snooze.shared';
import { command } from './api';
import { useNow } from './clock';
import { useT } from './i18n';

export const SNOOZES_CHANGED = 'duckdock-snoozes';
const HOUR_MS = 3_600_000;
const SOON_HOURS = 2;
const MORNING_HOUR = 9;
const PICK_WIDTH = 420;
const MENU_WIDTH = 260;
const LOCAL_ISO_CHARS = 16;

export interface Snoozing { list: SnoozedShown[]; isSnoozed: (kind: SnoozeKind, id: string, wait?: string) => boolean }

let known: SnoozedShown[] = [];
let loaded = false;
const listeners = new Set<() => void>();
const told = () => listeners.forEach((fn) => fn());
const load = () => { command<SnoozedShown[]>('attention.snoozed').then((list) => { known = list; told(); }, () => undefined); };
function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!loaded) { loaded = true; load(); window.addEventListener(SNOOZES_CHANGED, load); }
  return () => { listeners.delete(fn); };
}

function useWakeTick(list: SnoozedShown[]): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const wake = nextWake(list, now);
    if (wake === null) return undefined;
    const timer = setTimeout(() => setNow(Date.now()), wake - now);
    return () => clearTimeout(timer);
  }, [list, now]);
  return now;
}

export function useSnoozes(): Snoozing {
  const list = useSyncExternalStore(subscribe, () => known);
  const now = useWakeTick(list);
  return useMemo(() => ({
    list: list.filter((one) => one.until > now),
    isSnoozed: (kind, id, wait) => !!snoozedNow(list, kind, snoozeItem(id, wait), now),
  }), [list, now]);
}

export function useAwakeTasks<T extends { id: string; waiting?: { kind: string } | null }>(tasks: T[]): T[] {
  const { isSnoozed } = useSnoozes();
  return useMemo(() => tasks.filter((task) => !task.waiting || !isSnoozed('task', task.id, task.waiting.kind)), [tasks, isSnoozed]);
}

export const soonAt = (now: number) => now + SOON_HOURS * HOUR_MS;
export function tomorrowMorning(now: number): number {
  const at = new Date(now);
  at.setDate(at.getDate() + 1);
  at.setHours(MORNING_HOUR, 0, 0, 0);
  return at.getTime();
}
const ISO_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const MINUTE_MS = 60_000;
const isIsoDateTime = (value: string): value is ISODateTimeString => ISO_LOCAL.test(value);
function localIso(at: number): ISODateTimeString | undefined {
  const shifted = new Date(at - new Date(at).getTimezoneOffset() * MINUTE_MS).toISOString().slice(0, LOCAL_ISO_CHARS);
  return isIsoDateTime(shifted) ? shifted : undefined;
}

interface Target { kind: SnoozeKind; id: string; wait?: string | undefined }
export const snooze = (target: Target, until: number) => command<SnoozedShown>('attention.snooze', { ...target, until }).then(() => window.dispatchEvent(new Event(SNOOZES_CHANGED)));
export const wake = (target: Target) => command('attention.wake', target).then(() => window.dispatchEvent(new Event(SNOOZES_CHANGED)));

function PickTime({ target, onClose, notify }: { target: Target; onClose: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [value, setValue] = useState<ISODateTimeString | undefined>(() => localIso(tomorrowMorning(Date.now())));
  const now = useNow(MINUTE_MS);
  const until = value ? new Date(value).getTime() : NaN;
  const minimum = localIso(now);
  const save = () => { void snooze(target, until).then(onClose, (e: unknown) => notify(e instanceof Error ? e.message : String(e))); };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={PICK_WIDTH} padding={4}>
      <DialogHeader title={t.snooze.pickTitle} subtitle={t.snooze.pickHint} onOpenChange={onClose} />
      <div className="snooze-pick">
        <DateTimeInput label={t.snooze.until} {...(value ? { value } : {})} {...(minimum ? { min: minimum } : {})} onChange={setValue} />
        <span className="snooze-pick-actions">
          <Button variant="ghost" label={t.snooze.cancel} onClick={onClose} />
          <Button variant="primary" label={t.snooze.save} isDisabled={!(until > now)} onClick={save} />
        </span>
      </div>
    </Dialog>
  );
}

const clock = (at: number, locale: string) => new Date(at).toLocaleString(locale, { weekday: 'short', hour: '2-digit', minute: '2-digit' });

export function SnoozeMenu({ target, notify = () => undefined }: { target: Target; notify?: (m: string) => void }) {
  const t = useT();
  const [picking, setPicking] = useState(false);
  const put = (until: number) => { void snooze(target, until).then(() => notify(t.snooze.done(clock(until, t.time.locale))), (e: unknown) => notify(e instanceof Error ? e.message : String(e))); };
  const now = useNow(MINUTE_MS);
  return (
    <>
      <DropdownMenu
        button={{ label: t.snooze.label, variant: 'ghost', size: 'sm' }} alignment="end" menuWidth={MENU_WIDTH}
        items={[
          { label: t.snooze.soon, endContent: clock(soonAt(now), t.time.locale), onClick: () => put(soonAt(Date.now())) },
          { label: t.snooze.tomorrow, endContent: clock(tomorrowMorning(now), t.time.locale), onClick: () => put(tomorrowMorning(Date.now())) },
          { type: 'divider' },
          { label: t.snooze.pick, onClick: () => setPicking(true) },
        ]}
      />
      {picking && <PickTime target={target} onClose={() => setPicking(false)} notify={notify} />}
    </>
  );
}
