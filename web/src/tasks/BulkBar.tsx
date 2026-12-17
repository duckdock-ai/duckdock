import { useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, command, personMoves, type Status, type Task } from '../platform/api';
import { ask } from '../platform/confirm';
import { More } from '../platform/More';
import { useT, type Dict } from '../platform/i18n';
import type { Picks } from '../platform/pickRange';
import { discussed } from './taskActions';
import { bulkOffers, patchOf, type BulkAction, type Offer, type Skip } from './bulkPick';

interface BulkAnswer { results: { id: string; ok: boolean; error?: string }[] }
const ASKED: Partial<Record<BulkAction, keyof Dict['task']['bulkAsk']>> = { stop: 'stop', done: 'done', archive: 'archive' };

const labelOf = (t: Dict, action: BulkAction): string => ({ discuss: t.task.discuss, backlog: t.task.bulkBacklog, stop: t.task.bulkStop, start: t.task.quickStart, done: t.task.bulkDone, archive: t.task.archive, restore: t.task.restore })[action];
const skipWhy = (t: Dict, skip: Skip<Status>): string => ('status' in skip ? t.task.bulkSkip[skip.reason](t.status[skip.status].title) : t.task.bulkSkip[skip.reason]);
const whyList = (t: Dict, skipped: Skip<Status>[]): string => skipped.map((skip) => (skipped.length > 1 ? t.task.bulkSkipCount(skipWhy(t, skip), skip.count) : skipWhy(t, skip))).join('; ');
const skipCount = (skipped: Skip<Status>[]): number => skipped.reduce((n, skip) => n + skip.count, 0);
const skipsText = (t: Dict, skipped: Skip<Status>[]): string => (skipped.length ? t.task.bulkSkips(skipCount(skipped), whyList(t, skipped)) : '');
const skippedText = (t: Dict, skipped: Skip<Status>[]): string => (skipped.length ? t.task.bulkSkipped(skipCount(skipped), whyList(t, skipped)) : '');

function answerText(t: Dict, offer: Offer<Status, Task>, { results }: BulkAnswer): string {
  const failed = results.filter((r) => !r.ok);
  const done = results.length - failed.length;
  const named = failed.map((r) => t.task.bulkFailed(offer.ready.find((x) => x.id === r.id)?.title ?? r.id, r.error ?? '')).join('; ');
  return [failed.length ? t.task.bulkPartly(done, results.length, named) : t.task.bulkChanged(done), skippedText(t, offer.skipped)].filter(Boolean).join('. ');
}

export function BulkBar({ tasks, picks, notify, more }: { tasks: Task[]; picks: Picks; notify: (m: string) => void; more?: ReactNode }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<BulkAction | null>(null);
  const offers = bulkOffers(tasks, personMoves);
  const shownHint = offers.find((o) => o.action === hint);
  const apply = async (offer: Offer<Status, Task>) => {
    const asked = ASKED[offer.action];
    const skips = skipsText(t, offer.skipped);
    if (asked && !await ask([t.task.bulkAsk[asked](offer.ready.length), skips].filter(Boolean).join(' '), labelOf(t, offer.action))) return;
    setBusy(true);
    try {
      const answer = offer.action === 'discuss' ? await discussed(offer.ready) : await command<BulkAnswer>('tasks.update', { ids: offer.ready.map((x) => x.id), ...patchOf(offer.action) });
      notify(answerText(t, offer, answer));
      picks.set(answer.results.filter((r) => !r.ok).map((r) => r.id));
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  if (!tasks.length) return null;
  const remove = async () => {
    if (!await ask(t.task.bulkDeleteConfirm(tasks.length), t.common.delete)) return;
    Promise.all(tasks.map((x) => api<{ snapshot: boolean }>(`/tasks/${x.id}`, 'DELETE'))).then((gone) => { if (gone.some((r) => r.snapshot)) notify(t.task.deletedKept); picks.set([]); }).catch((e: Error) => notify(e.message));
  };
  return (
    <div className="bulk-bar" role="toolbar" aria-label={t.task.bulkSelected(tasks.length)}>
      <b>{t.task.bulkSelected(tasks.length)}</b>
      {offers.map((offer) => (
        <span key={offer.action} className="bulk-action" onMouseEnter={() => setHint(offer.action)} onMouseLeave={() => setHint(null)} onFocus={() => setHint(offer.action)} onBlur={() => setHint(null)}>
          <Button size="sm" label={`${labelOf(t, offer.action)} · ${offer.ready.length}`} isDisabled={busy} onClick={() => void apply(offer)} />
        </span>
      ))}
      {more}
      <span className="bulk-hint" title={shownHint ? skipsText(t, shownHint.skipped) || undefined : undefined}>{shownHint && <Text type="supporting" color="secondary" maxLines={1}>{skipsText(t, shownHint.skipped)}</Text>}</span>
      <Button size="sm" variant="ghost" label={t.task.bulkClear} onClick={() => picks.set([])} />
      <More label={t.task.actions} alignment="end" items={[{ label: `${t.common.delete} · ${tasks.length}`, onClick: () => void remove() }]} />
    </div>
  );
}
