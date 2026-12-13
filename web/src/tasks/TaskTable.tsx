import { spentOf, tokensCount } from '../platform/PulseNote';
import { useMemo } from 'react';
import { taskMark } from './shownTasks';
import { Blob, lookOf } from '../agents/Blob';
import { taskRoute, taskStatus, type ProjectStatus, type State, type Task, isStory } from '../platform/api';
import { useT } from '../platform/i18n';
import { PropValue, sortKey, valuesOf, type Property } from '../platform/props';
import { RecordTable, type Column, type RowGroups, type TableSort } from '../platform/RecordTable';
import { TaskQuick, type Act } from './taskActions';
import { StatusMark } from '../platform/StatusMark';

export type TableView = TableSort;
const STEP_BLOB = 20;

const byUpdate = (a: Task, b: Task) => a.updated - b.updated;
function underStories(ordered: Task[]): Task[] {
  const listed = new Set(ordered.map((x) => x.id));
  return ordered.flatMap((x) => (x.parent_id && listed.has(x.parent_id) ? [] : [x, ...ordered.filter((c) => c.parent_id === x.id)]));
}

export function TaskTable({ tasks, schema, statuses, state, view, onView, openTask, onOpen, groups, picked, onPick, act, notify }: { picked: string[]; onPick: (ids: string[]) => void; act: Act; notify: (m: string) => void; groups?: RowGroups<Task>; tasks: Task[]; schema: Property[]; statuses: ProjectStatus[]; state: State; view: TableView; onView: (v: TableView) => void; openTask: string | null; onOpen: (id: string) => void }) {
  const t = useT();
  const columns = useMemo((): Column<Task>[] => {
    const when = (ts: number) => new Date(ts).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const step = (task: Task) => { const { pipeline, stage, agent } = taskRoute(task, state); return isStory(task) ? '' : <span className="step-cell">{agent && <Blob look={lookOf(agent)} size={STEP_BLOB} busy={task.status === 'running'} />}{stage?.name ?? (pipeline ? pipeline.name : agent?.name ?? '')}</span>; };
    return [
      { id: 'title', name: t.table.task, key: (x) => x.title.toLowerCase(), className: (x) => `title${x.parent_id ? ' in-story' : ''}${isStory(x) ? ' story' : ''}`, cell: (x) => <div><StatusMark status={x.status} label={t.status[x.status].title} /><span title={x.title}>{x.title}</span></div> },
      { id: 'status', name: t.table.status, key: (x) => { const shown = taskStatus(x, statuses); return shown ? statuses.indexOf(shown) : statuses.length; }, cell: (x) => <span className={`chip chip-${taskStatus(x, statuses)?.color ?? 'gray'}`}>{taskStatus(x, statuses)?.name ?? t.status[x.status].title}</span> },
      { id: 'step', name: t.table.step, dim: true, cell: step },
      ...schema.map((p): Column<Task> => ({ id: p.id, name: p.name, minor: true, key: (x) => sortKey(p, valuesOf(x)[p.id]), cell: (x) => <PropValue prop={p} value={valuesOf(x)[p.id]} /> })),
      { id: 'cost', name: t.table.cost, numeric: true, dim: true, minor: true, key: (x) => spentOf(x), cell: (x) => (spentOf(x) > 0 ? tokensCount(t, spentOf(x)) : '') },
      { id: 'updated', name: t.table.updated, dim: true, minor: true, key: (x) => x.updated, cell: (x) => when(x.updated) },
      { id: 'quick', name: '', className: () => 'quick', cell: (x) => <TaskQuick task={x} act={act} notify={notify} onOpen={onOpen} /> },
    ];
  }, [t, schema, statuses, state, act, notify, onOpen]);
  return <RecordTable rows={tasks} columns={columns} idOf={(x) => x.id} sort={view} onSort={onView} open={openTask} onOpen={onOpen} none={t.table.none} tie={byUpdate} arrange={underStories} mark={taskMark} groups={groups} pick={{ ids: picked, onChange: onPick, label: (x) => t.task.bulkPick(x.title), all: t.task.bulkPickAll }} />;
}
