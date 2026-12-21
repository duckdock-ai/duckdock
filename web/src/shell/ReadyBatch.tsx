import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, type ReadySorted, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NeedCard } from '../tasks/NeedCard';
import { READY_TOGETHER_LEAST } from '../../../server/src/shapes/readyBatch.shared';

const mayGoTogether = (task: Task): boolean => task.waiting?.kind === 'accept' && task.decides === true;
const isAccepting = (task: Task): boolean => typeof task.accepting === 'number';

export interface Together { tasks: Task[]; apart: Record<string, string> }
export function useReadyTogether(projectId: string, needs: Task[], notify: (m: string) => void): Together {
  const candidates = needs.filter(mayGoTogether);
  const enough = candidates.length >= READY_TOGETHER_LEAST;
  const signature = candidates.map((task) => `${task.id}:${task.updated}`).join(',');
  const [ready, setReady] = useState<string[]>([]);
  const [apart, setApart] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!enough) return;
    let alive = true;
    api<ReadySorted>(`/projects/${projectId}/ready-tasks`).then((sorted) => { if (!alive) return; setReady([...sorted.ready, ...sorted.accepting].map((one) => one.id)); setApart(Object.fromEntries(sorted.single.map((one) => [one.id, one.why]))); }).catch((e: Error) => notify(e.message));
    return () => { alive = false; };
  }, [projectId, signature, enough, notify]);
  const together = enough ? candidates.filter((task) => ready.includes(task.id)) : [];
  return together.length >= READY_TOGETHER_LEAST ? { tasks: together, apart: enough ? apart : {} } : { tasks: [], apart: {} };
}

interface Props { tasks: Task[]; projectId: string; openTask: string | null; onOpen: (id: string) => void; notify: (m: string) => void }

interface Accepting { sending: boolean; accept: () => void }
function useAcceptAll({ tasks, projectId, notify }: Omit<Props, 'openTask' | 'onOpen'>): Accepting {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const accept = () => {
    setBusy(true);
    api<{ accepted: string[]; single: { id: string }[] }>(`/projects/${projectId}/ready-tasks/accept`, 'POST', { ids: tasks.filter((task) => !isAccepting(task)).map((task) => task.id), undoable: true })
      .then((done) => { if (done.single.length) notify(t.mine.ready.skipped(done.single.length)); })
      .catch((e: Error) => notify(e.message))
      .finally(() => setBusy(false));
  };
  return { sending: busy || tasks.every(isAccepting), accept };
}

function AcceptAll({ accepting }: { accepting: Accepting }) {
  const t = useT();
  return <Button size="sm" variant="primary" isDisabled={accepting.sending} label={accepting.sending ? t.task.sending : t.mine.ready.acceptAll} onClick={accepting.accept} />;
}

export function ReadyBatch({ tasks, projectId, openTask, onOpen, notify }: Props) {
  const t = useT();
  const accepting = useAcceptAll({ tasks, projectId, notify });
  return (
    <details className="ask-card ready-batch">
      <summary className="ask-card-head">
        <Badge variant="green" label={t.mine.ready.badge} />
        <span className="ask-card-title"><Text weight="semibold" maxLines={2}>{t.mine.ready.line(tasks.length)}</Text></span>
        <span className="ask-card-quick" onClick={(e) => e.preventDefault()}>
          <AcceptAll accepting={accepting} />
        </span>
        <span className="ask-card-gist"><Text type="supporting" color="secondary" maxLines={1}>{tasks.map((task) => task.title).join(' · ')}</Text></span>
      </summary>
      <div className="ask-card-body">
        <Text type="supporting" color="secondary">{t.mine.ready.review}</Text>
        <div className="ready-batch-list">
          {tasks.map((task) => <NeedCard key={task.id} task={task} isOpen={openTask === task.id} onOpen={onOpen} notify={notify} />)}
        </div>
        <footer className="ask-card-foot"><AcceptAll accepting={accepting} /></footer>
      </div>
    </details>
  );
}
