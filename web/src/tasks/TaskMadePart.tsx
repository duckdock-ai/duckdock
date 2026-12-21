import { Text } from '@astryxdesign/core/Text';
import type { Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { MadeChips } from '../chat/LiveRefs';
import { madeAnything, useTaskOutputs } from '../chat/taskOutputs';

export function TaskMadePart({ task, notify }: { task: Task; notify: (m: string) => void }) {
  const t = useT();
  const made = useTaskOutputs([task], notify)(task.id);
  if (!madeAnything(made)) return null;
  return (
    <section className="task-made" aria-label={t.task.made}>
      <Text type="supporting" weight="semibold" color="secondary">{t.task.made}</Text>
      <MadeChips made={made} projectId={task.project_id} copy={task.worktree ? task.id : ''} />
    </section>
  );
}
