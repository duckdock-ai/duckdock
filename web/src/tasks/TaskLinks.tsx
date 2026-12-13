import type { Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { StatusMark } from '../platform/StatusMark';
import { showTask } from '../platform/route';

export function TaskLinks({ tasks }: { tasks: Task[] }) {
  const t = useT();
  return (
    <>
      {tasks.map((x) => (
        <span key={x.id} className="story-task"><StatusMark status={x.status} label={t.status[x.status].title} /><button type="button" className="link" onClick={() => showTask(x.project_id, x.id)}>{x.title}</button></span>
      ))}
    </>
  );
}
