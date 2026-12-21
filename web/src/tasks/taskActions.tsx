import { createContext, useContext, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ContextMenu } from '@astryxdesign/core/ContextMenu';
import { api, command, isEpic, personMoves, type Status, type Task, type TaskAction } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT, type Dict } from '../platform/i18n';
import { DISCUSSED, rowMoves } from './bulkPick';
import { showChatLine } from '../platform/chatPlace';
import { showTaskThread } from '../platform/taskTab';
import { More } from '../platform/More';
import type { DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { askTalkOver } from '../platform/talkOver';

export type Act = (work: Promise<unknown>) => void;
export interface Doing { task: Task; act: Act; notify: (m: string) => void; onOpen?: (id: string) => void; onGone?: () => void; steps?: string[] }
interface Item { label: string; onClick: () => void; description?: string; isDisabled?: boolean }
const TASK_MENU_WIDTH = 280;
const moved = (task: Task, status: Status) => api(`/tasks/${task.id}`, 'PATCH', { status });
export interface Discussed { conversation_id: string; line_id: number; results: { id: string; ok: boolean; error?: string }[] }
export async function discussed(tasks: Task[]): Promise<Discussed> {
  const answer = await command<Discussed>('task.discuss', { ids: tasks.map((x) => x.id) });
  const [only] = tasks;
  if (only && tasks.length === 1) { askTalkOver(only.id); showTaskThread(only.project_id, only.id); }
  else await showChatLine(only?.project_id ?? '', answer.conversation_id, answer.line_id);
  return answer;
}
export const discussTask = (task: Task, notify: (m: string) => void): Promise<void> => discussed([task]).then(({ results }) => { const refused = results.find((r) => !r.ok); if (refused) notify(refused.error ?? ''); });
export async function finishing(task: Task, status: Status | undefined, t: Dict): Promise<boolean> {
  if (status !== 'done' || !task.skips_delivery) return true;
  return ask(t.moves.doneSkips(task.branch ?? ''), t.moves.doneSkipsConfirm);
}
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
    act(removed(task).then(() => onGone?.()));
  };
  const byStatus: Record<Status, Item | null> = {
    backlog: { label: t.task.quickStart, onClick: () => act(moved(task, 'ready')) },
    ready: { label: t.task.quickUnqueue, onClick: () => act(moved(task, 'backlog')) },
    running: { label: t.task.stopAgent, onClick: () => act(api(`/tasks/${task.id}/stop`, 'POST')) },
    review: open && { label: t.task.quickReview, onClick: open },
    blocked: open && { label: t.task.quickAnswer, onClick: open },
    done: { label: t.task.archive, onClick: () => act(archived(task, true)) },
  };
  const waiting = isEpic(task) && task.status !== 'done';
  const quick = task.archived ? { label: t.task.restore, onClick: () => act(archived(task, false)) } : waiting ? null : byStatus[task.status];
  const talk = !task.archived && !isEpic(task) && DISCUSSED.includes(task.status) ? [{ label: t.task.discuss, onClick: () => act(discussTask(task, notify)) }] : [];
  const moves = rowMoves(task, personMoves).map((status) => ({ label: task.status === 'blocked' && status === 'ready' ? t.task.continueWork : t.task.moveTo(t.status[status].title), onClick: () => { void finishing(task, status, t).then((go) => { if (go) act(moved(task, status)); }); } }));
  return {
    quick,
    items: [
      ...(quick ? [quick] : []),
      ...talk,
      ...moves,
      ...fromPlugins,
      ...(task.status === 'done' && !isEpic(task) ? [{ label: t.evals.makeCase, onClick: () => act(command('eval.case_from_task', { task_id: task.id }).then(() => notify(t.evals.made))) }] : []),
      { label: t.task.learnNow, onClick: () => { notify(t.task.learnStarted); act(api(`/tasks/${task.id}/learn`, 'POST')); } },
      { label: t.task.deleteTask, onClick: () => void remove() },
    ],
  };
}

export function TaskMenu({ first = [], view = [], ...doing }: Doing & { first?: Item[]; view?: DropdownMenuOption[] }) {
  const t = useT();
  const { items } = useTaskActions(doing);
  const restarts = (doing.steps ?? []).map((step) => ({ label: t.task.restartAt(step), onClick: () => doing.act(command('task.restart_at', { id: doing.task.id, step })) }));
  const actions = [...first, ...items, ...restarts];
  const shown: DropdownMenuOption[] = view.length ? [...actions, { type: 'divider' }, ...view] : actions;
  return <More label={t.task.actions} alignment="end" menuWidth={TASK_MENU_WIDTH} items={shown} />;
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
