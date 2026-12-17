import { Text } from '@astryxdesign/core/Text';
import type { Project, Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { StatusMark } from '../platform/StatusMark';
import { showTask, showTaskBeside } from '../platform/route';

export function TaskLinks({ tasks, home }: { tasks: Task[]; home?: string }) {
  const t = useT();
  const open = (x: Task) => (home && x.project_id !== home ? showTaskBeside(x.id) : showTask(x.project_id, x.id));
  return (
    <>
      {tasks.map((x) => {
        const pull = x.pulls?.[0];
        return (
          <span key={x.id} className="epic-task">
            <StatusMark status={x.status} label={t.status[x.status].title} />
            <button type="button" className="link" onClick={() => open(x)}>{x.title}</button>
            {home && pull ? <a className="epic-task-where" href={pull.url} target="_blank" rel="noreferrer">#{pull.number}</a> : home && x.branch && <Text type="supporting" color="secondary" maxLines={1}>{x.branch}</Text>}
          </span>
        );
      })}
    </>
  );
}

export function EpicTaskLinks({ epic, tasks, projects }: { epic: Task; tasks: Task[]; projects: Project[] }) {
  const t = useT();
  const order = [epic.project_id, ...new Set(tasks.map((x) => x.project_id).filter((id) => id !== epic.project_id))];
  const groups = order.map((id) => ({ id, tasks: tasks.filter((x) => x.project_id === id) })).filter((group) => group.tasks.length > 0);
  if (groups.length < 2) return <TaskLinks tasks={tasks} />;
  return (
    <>
      {groups.map((group) => (
        <div key={group.id} className="epic-project">
          <Text type="supporting" weight="semibold" color="secondary">{t.task.epicInProject(projects.find((p) => p.id === group.id)?.name ?? group.id, group.tasks.filter((x) => x.status === 'done').length, group.tasks.length)}</Text>
          <TaskLinks tasks={group.tasks} home={epic.project_id} />
        </div>
      ))}
    </>
  );
}
