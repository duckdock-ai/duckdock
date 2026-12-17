import { Text } from '@astryxdesign/core/Text';
import { readMove, statusesOf, STATUS_EVENT, type Project, type ProjectStatus, type Status, type Task, type TaskEvent } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { moverName } from '../platform/Said';

export const stateName = (t: Dict, statuses: ProjectStatus[], state: Status) => statuses.find((s) => s.state === state)?.name ?? t.status[state].title;

export const shownStatusOf = (t: Dict, project: Pick<Project, 'statuses'> | undefined, task: Pick<Task, 'status' | 'status_id'>) => statusesOf(project).find((s) => s.id === task.status_id)?.name ?? t.status[task.status].title;

export function lastMoveTo(events: TaskEvent[], state: Status): { event: TaskEvent; by: string; why: string; behalf: string } | null {
  for (const event of events.toReversed()) {
    if (event.kind !== STATUS_EVENT) continue;
    const move = readMove(event.detail);
    if (move?.to === state) return { event, by: move.by, why: move.why, behalf: move.behalf };
  }
  return null;
}

export function StatusLine({ event, statuses, time }: { event: TaskEvent; statuses: ProjectStatus[]; time: string }) {
  const t = useT();
  const move = readMove(event.detail);
  if (!move) return <div className="status-line"><Text type="supporting" color="secondary">{event.text} · {time}</Text></div>;
  const parts = [moverName(t, move.by, move.behalf), `${stateName(t, statuses, move.from)} → ${stateName(t, statuses, move.to)}`, move.why, move.skips ? t.moves.noMerge : '', time].filter(Boolean);
  return (
    <div className="status-line" role="note">
      <span className="status-line-mark" aria-hidden="true">↳</span>
      <Text type="supporting" color="secondary">{parts.join(' · ')}</Text>
    </div>
  );
}
