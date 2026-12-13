import { arrived, NO_TRAIL, type Trail } from '../../../server/src/shapes/trail.shared';
import type { Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';

let trail: Trail = NO_TRAIL;
export const followedLink = (): void => { trail = { ...trail, followed: true }; };
export const leftTasks = (): void => { trail = NO_TRAIL; };
export const cameTo = (task: string): string[] => { trail = arrived(trail, task); return trail.before; };

export function TaskTrail({ before, tasks, onOpen }: { before: string[]; tasks: Task[]; onOpen: (id: string) => void }) {
  const t = useT();
  const known = before.flatMap((id) => { const task = tasks.find((x) => x.id === id); return task ? [task] : []; });
  const last = known.at(-1);
  if (!last) return null;
  return (
    <nav className="task-trail" aria-label={t.task.trail}>
      <button type="button" className="icon-btn tip start" aria-label={t.task.trailBack(last.title)} onClick={() => onOpen(last.id)}><NavIcon name="back" /></button>
      {known.map((task) => <span key={task.id} className="task-crumb"><button type="button" className="link" title={task.title} onClick={() => onOpen(task.id)}>{task.title}</button><span aria-hidden="true">›</span></span>)}
    </nav>
  );
}
