import { Text } from '@astryxdesign/core/Text';
import { AgentText } from '../chat/Feed';
import { api, isEpic, type Task } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { newRequestId } from '../platform/requestId';

export function catchUpItem(task: Task, t: Dict, { busy, act, onAsked }: { busy: boolean; act: (p: Promise<unknown>) => void; onAsked: () => void }) {
  if (task.status === 'running' || isEpic(task)) return null;
  return { label: t.task.catchUp, description: t.task.catchUpHint, isDisabled: busy, onClick: () => act(api(`/tasks/${task.id}/talk`, 'POST', { text: t.task.catchUpAsk, request_id: newRequestId() }).then(onAsked)) };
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
