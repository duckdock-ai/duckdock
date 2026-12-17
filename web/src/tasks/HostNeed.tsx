import type { Task } from '../platform/api';
import { PullSetup, usePullSetup } from '../projects/PullSetup';
import { HostDialog } from '../settings/HostOffer';

function PullNeed({ task, notify }: { task: Task; notify: (m: string) => void }) {
  const { setup, reload } = usePullSetup(task.project_id, task.id);
  if (!setup?.steps.length) return null;
  return <PullSetup setup={setup} projectId={task.project_id} connect={(onClose) => <HostDialog service="github" site="" own={false} onClose={onClose} notify={notify} />} onChanged={reload} notify={notify} />;
}

export function HostNeed({ task, notify }: { task: Task; notify: (m: string) => void }) {
  return task.waiting?.kind === 'held' && task.hosting ? <PullNeed task={task} notify={notify} /> : null;
}
