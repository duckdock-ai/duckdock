import { createContext, useContext, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ContextMenu } from '@astryxdesign/core/ContextMenu';
import { api, command, isStory, type Status, type Task, type TaskAction } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';
import { More } from '../platform/More';

export type Act = (work: Promise<unknown>) => void;
export interface Doing { task: Task; act: Act; notify: (m: string) => void; onOpen?: (id: string) => void; onGone?: () => void; steps?: string[] }
interface Item { label: string; onClick: () => void }
const TASK_MENU_WIDTH = 280;
const moved = (task: Task, status: Status) => api(`/tasks/${task.id}`, 'PATCH', { status });
const archived = (task: Task, on: boolean) => api(`/tasks/${task.id}/archive`, 'POST', { archived: on });
const removed = (task: Task) => api<{ snapshot: boolean }>(`/tasks/${task.id}`, 'DELETE');

const PluginActions = createContext<TaskAction[]>([]);
export const PluginActionsProvider = PluginActions.Provider;

export function useTaskActions({ task, act, notify, onOpen, onGone }: Doing): { quick: Item | null; items: Item[] } {
  const t = useT();
  const fromPlugins = useContext(PluginActions).map((action) => ({ label: action.label, onClick: () => act(api(`/commands/${action.command}`, 'POST', { task_id: task.id })) }));
  const open = onOpen ? () => onOpen(task.id) : null;
  const remove = async () => {
    if (!await ask(t.task.deleteConfirm, t.common.delete)) return;
    act(removed(task).then((r) => { if (r.snapshot) notify(t.task.deletedKept); onGone?.(); }));
  };
  const byStatus: Record<Status, Item | null> = {
    backlog: { label: t.task.quickStart, onClick: () => act(moved(task, 'ready')) },
    ready: { label: t.task.quickUnqueue, onClick: () => act(moved(task, 'backlog')) },
    running: { label: t.task.stopAgent, onClick: () => act(api(`/tasks/${task.id}/stop`, 'POST')) },
    review: open && { label: t.task.quickReview, onClick: open },
    blocked: open && { label: t.task.quickAnswer, onClick: open },
    done: { label: t.task.archive, onClick: () => act(archived(task, true)) },
  };
  const waiting = isStory(task) && task.status !== 'done';
  const quick = task.archived ? { label: t.task.restore, onClick: () => act(archived(task, false)) } : waiting ? null : byStatus[task.status];
  return {
    quick,
    items: [
      ...(quick ? [quick] : []),
      ...fromPlugins,
      { label: t.task.learnNow, onClick: () => { notify(t.task.learnStarted); act(api(`/tasks/${task.id}/learn`, 'POST')); } },
      { label: t.task.deleteTask, onClick: () => void remove() },
    ],
  };
}

export function TaskMenu(doing: Doing) {
  const t = useT();
  const { items } = useTaskActions(doing);
  const restarts = (doing.steps ?? []).map((step) => ({ label: t.task.restartAt(step), onClick: () => doing.act(command('task.restart_at', { id: doing.task.id, step })) }));
  return <More label={t.task.actions} alignment="end" menuWidth={TASK_MENU_WIDTH} items={[...items, ...restarts]} />;
}

export function TaskQuick({ menuOnly = false, ...doing }: Doing & { menuOnly?: boolean }) {
  const { quick } = useTaskActions(doing);
  return (
    <span className="task-quick" role="presentation" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {quick && !menuOnly && <Button variant="ghost" size="sm" label={quick.label} onClick={quick.onClick} />}
      <TaskMenu {...doing} />
    </span>
  );
}

export function TaskContext({ children, ...doing }: Doing & { children: ReactNode }) {
  const t = useT();
  const { items } = useTaskActions(doing);
  return <ContextMenu items={items} label={t.task.actions} menuWidth={TASK_MENU_WIDTH}>{children}</ContextMenu>;
}

export function BulkBar({ tasks, act, notify, onClear, more }: { tasks: Task[]; act: Act; notify: (m: string) => void; onClear: () => void; more?: ReactNode }) {
  const t = useT();
  const live = tasks.filter((x) => !x.archived);
  const groups = {
    start: live.filter((x) => x.status === 'backlog' && !isStory(x)),
    unqueue: live.filter((x) => x.status === 'ready'),
    archive: live.filter((x) => x.status === 'done'),
    restore: tasks.filter((x) => !!x.archived),
  };
  const each = (list: Task[], work: (task: Task) => Promise<unknown>) => () => act(Promise.all(list.map(work)));
  const remove = async () => {
    if (!await ask(t.task.bulkDeleteConfirm(tasks.length), t.common.delete)) return;
    act(Promise.all(tasks.map(removed)).then((gone) => { if (gone.some((r) => r.snapshot)) notify(t.task.deletedKept); onClear(); }));
  };
  const offer = (label: string, list: Task[], work: (task: Task) => Promise<unknown>) => list.length > 0 && <Button key={label} size="sm" label={`${label} · ${list.length}`} onClick={each(list, work)} />;
  return (
    <div className="bulk-bar" role="toolbar" aria-label={t.task.bulkSelected(tasks.length)}>
      <b>{t.task.bulkSelected(tasks.length)}</b>
      {offer(t.task.quickStart, groups.start, (x) => moved(x, 'ready'))}
      {offer(t.task.quickUnqueue, groups.unqueue, (x) => moved(x, 'backlog'))}
      {offer(t.task.archive, groups.archive, (x) => archived(x, true))}
      {offer(t.task.restore, groups.restore, (x) => archived(x, false))}
      {more}
      <Button size="sm" variant="ghost" label={`${t.common.delete} · ${tasks.length}`} onClick={() => void remove()} />
      <span className="spacer" />
      <Button size="sm" variant="ghost" label={t.task.bulkClear} onClick={onClear} />
    </div>
  );
}
