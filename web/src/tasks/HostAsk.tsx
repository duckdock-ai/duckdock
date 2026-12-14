import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, reportOf, type Task } from '../platform/api';
import { useT } from '../platform/i18n';

type Choice = 'task' | 'project' | 'refuse';

function HostRow({ task, host }: { task: Task; host: string }) {
  const t = useT();
  const [busy, setBusy] = useState<Choice | null>(null);
  const [error, setError] = useState('');
  const choose = (choice: Choice) => {
    setBusy(choice);
    setError('');
    api('/commands/task.access', 'POST', { id: task.id, host, choice }).catch((e: Error) => setError(e.message)).finally(() => setBusy(null));
  };
  return (
    <div className="host-ask" role="group" aria-label={t.task.hostAsk(host)}>
      <Text type="body"><span className="host-ask-text">{t.task.hostAskBefore}<code>{host}</code></span></Text>
      <div className="host-ask-actions">
        <Button size="sm" variant="primary" label={t.task.hostAllowTask} isLoading={busy === 'task'} isDisabled={busy !== null} onClick={() => choose('task')} />
        <Button size="sm" variant="secondary" label={t.task.hostAllowProject} isLoading={busy === 'project'} isDisabled={busy !== null} onClick={() => choose('project')} />
        <Button size="sm" variant="ghost" label={t.task.hostRefuse} isLoading={busy === 'refuse'} isDisabled={busy !== null} onClick={() => choose('refuse')} />
      </div>
      {error && <Text type="supporting"><span className="form-error">{error}</span></Text>}
    </div>
  );
}

export function HostAsk({ task }: { task: Task }) {
  const hosts = reportOf(task).held?.hosts ?? [];
  if (task.status !== 'review' || !hosts.length) return null;
  return <div className="host-asks">{hosts.map((host) => <HostRow key={host} task={task} host={host} />)}</div>;
}
