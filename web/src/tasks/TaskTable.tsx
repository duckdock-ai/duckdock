import { tokensOf, tokensCount } from '../platform/PulseNote';
import { useMemo } from 'react';
import { taskMark } from './shownTasks';
import { Blob, lookOf } from '../agents/Blob';
import { epicProgress, shownState, taskRoute, taskStatus, type ProjectStatus, type State, type Task, isEpic } from '../platform/api';
import { useT } from '../platform/i18n';
import { PropValue, sortKey, valuesOf, type Property } from '../platform/props';
import { RecordTable, type Column, type RowGroups, type TableSort } from '../platform/RecordTable';
import { TaskQuick, type Act } from './taskActions';
import { StatusMark } from '../platform/StatusMark';
import { AutonomyMark } from './AutonomyField';
import type { Picks } from '../platform/pickRange';

export type TableView = TableSort;
const STEP_BLOB = 20;

const filled = (value: unknown) => value !== undefined && value !== null && value !== '' && !(Array.isArray(value) && !value.length);
const byUpdate = (a: Task, b: Task) => a.updated - b.updated;
function underEpics(ordered: Task[]): Task[] {
  const listed = new Set(ordered.map((x) => x.id));
  return ordered.flatMap((x) => (x.parent_id && listed.has(x.parent_id) ? [] : [x, ...ordered.filter((c) => c.parent_id === x.id)]));
}

export function TaskTable({ tasks, schema, statuses, state, view, onView, openTask, onOpen, groups, byStatus = false, picks, act, notify }: { picks: Picks; act: Act; notify: (m: string) => void; groups?: RowGroups<Task>; byStatus?: boolean; tasks: Task[]; schema: Property[]; statuses: ProjectStatus[]; state: State; view: TableView; onView: (v: TableView) => void; openTask: string | null; onOpen: (id: string) => void }) {
  const t = useT();
  const hideStatus = byStatus && groups !== undefined;
  const columns = useMemo((): Column<Task>[] => {
    const when = (ts: number) => new Date(ts).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const step = (task: Task) => { const { pipeline, stage, agent } = taskRoute(task, state); return isEpic(task) ? '' : <span className="step-cell">{agent && <Blob look={lookOf(agent)} size={STEP_BLOB} busy={task.status === 'running'} />}<span className="step-name">{stage?.name ?? (pipeline ? pipeline.name : agent?.name ?? '')}</span></span>; };
    return [
      { id: 'title', name: t.table.task, key: (x) => x.title.toLowerCase(), className: (x) => `title${x.parent_id ? ' in-epic' : ''}${isEpic(x) ? ' epic' : ''}`, cell: (x) => <div><StatusMark status={shownState(x)} label={t.status[shownState(x)].title} /><AutonomyMark task={x} tasks={state.tasks} /><span title={x.title}>{x.title}</span></div> },
      ...(hideStatus ? [] : ([{ id: 'status', name: t.table.status, key: (x) => { const shown = taskStatus(x, statuses); return shown ? statuses.indexOf(shown) : statuses.length; }, cell: (x) => { const progress = isEpic(x) ? epicProgress(x, state.tasks.filter((one) => !one.archived)) : null; return <span className={`chip chip-${taskStatus(x, statuses)?.color ?? 'gray'}`} title={progress ? t.board.epicFollows(progress.done, progress.tasks.length) : undefined}>{taskStatus(x, statuses)?.name ?? t.status[shownState(x)].title}</span>; } }] satisfies Column<Task>[])),
      { id: 'step', name: t.table.step, dim: true, cell: step },
      ...schema.filter((p) => tasks.some((x) => filled(valuesOf(x)[p.id]))).map((p): Column<Task> => ({ id: p.id, name: p.name, minor: true, key: (x) => sortKey(p, valuesOf(x)[p.id]), cell: (x) => <PropValue prop={p} value={valuesOf(x)[p.id]} /> })),
      ...(tasks.some((x) => tokensOf(x) > 0) ? [{ id: 'cost', name: t.table.cost, numeric: true, dim: true, minor: true, key: (x: Task) => tokensOf(x), cell: (x: Task) => (tokensOf(x) > 0 ? tokensCount(t, tokensOf(x)) : '') }] : []),
      { id: 'updated', name: t.table.updated, dim: true, minor: true, key: (x) => x.updated, cell: (x) => when(x.updated) },
      { id: 'quick', name: '', className: () => 'quick', cell: (x) => <TaskQuick task={x} act={act} notify={notify} onOpen={onOpen} /> },
    ];
  }, [t, schema, statuses, state, act, notify, onOpen, hideStatus, tasks]);
  return <RecordTable rows={tasks} columns={columns} idOf={(x) => x.id} sort={view} onSort={onView} open={openTask} onOpen={onOpen} none={t.table.none} tie={byUpdate} arrange={underEpics} mark={taskMark} groups={groups} pick={{ picks, label: (x) => t.task.bulkPick(x.title), all: t.task.bulkPickAll, group: t.task.bulkPickGroup }} />;
}
