import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { AgentText } from '../chat/Feed';
import { api, isEpic, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { newRequestId } from '../platform/requestId';

export function CatchUpButton({ task, busy, act, onAsked }: { task: Task; busy: boolean; act: (p: Promise<unknown>) => void; onAsked: () => void }) {
  const t = useT();
  if (task.status === 'running' || isEpic(task)) return null;
  const ask = () => act(api(`/tasks/${task.id}/talk`, 'POST', { text: t.task.catchUpAsk, request_id: newRequestId() }).then(onAsked));
  return (
    <>
      <span className="catch-up-wide"><Button size="sm" variant="secondary" label={t.task.catchUp} tooltip={t.task.catchUpHint} isDisabled={busy} onClick={ask} /></span>
      <span className="catch-up-narrow"><Button size="sm" variant="ghost" isIconOnly icon={<NavIcon name="history" />} label={t.task.catchUp} tooltip={`${t.task.catchUp}: ${t.task.catchUpHint}`} isDisabled={busy} onClick={ask} /></span>
    </>
  );
}

export function CatchUpNote({ task }: { task: Task }) {
  const t = useT();
  if (!task.catch_up) return null;
  const when = task.catch_up_at ? new Date(task.catch_up_at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <section className="catch-up-note" aria-label={t.task.catchUpTitle}>
      <Text type="supporting" weight="semibold" color="secondary">{[t.task.catchUpTitle, when].filter(Boolean).join(' · ')}</Text>
      <AgentText text={task.catch_up} />
    </section>
  );
}
