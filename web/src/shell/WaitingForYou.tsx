import type { Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { useForMe } from './Mine';

interface Props { tasks: Task[]; me: string | null; projectId: string; onOpen: () => void; notify: (m: string) => void }

export function WaitingForYou({ tasks, me, projectId, onOpen, notify }: Props) {
  const t = useT();
  const { waits } = useForMe(tasks, me, projectId, notify);
  if (!waits) return null;
  return (
    <button type="button" className="chat-waiting" onClick={onOpen}>
      <span className="chat-waiting-dot" aria-hidden="true" />
      <span className="chat-waiting-text">{t.mine.heading(waits)}</span>
      <NavIcon name="next" />
    </button>
  );
}

export function RailWaits({ tasks, me, projectId, notify }: Omit<Props, 'onOpen'>) {
  const { waits } = useForMe(tasks, me, projectId, notify);
  return waits ? <span className="bell-count">{waits}</span> : null;
}
