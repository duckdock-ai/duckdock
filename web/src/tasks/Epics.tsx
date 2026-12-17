import { useState, type DragEvent, type ReactNode } from 'react';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Text } from '@astryxdesign/core/Text';
import { StatusMark } from '../platform/StatusMark';
import { shownState, api, criteriaOf, isEpic, taskRoute, type Project, type State, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { AddLine } from './AddLine';

const EPIC_PIPS = ['blue', 'orange', 'green', 'yellow', 'red', 'gray'] as const;
export function EpicChip({ epic }: { epic: Pick<Task, 'id' | 'title'> }) {
  const sum = [...epic.id].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  return <span className="epic-chip" title={epic.title}><span className={`pip pip-${EPIC_PIPS[sum % EPIC_PIPS.length] ?? 'gray'}`} /><span>{epic.title}</span></span>;
}

const LOOSE = 'loose';
const DRAGGED = 'text/plain';
type Move = (taskId: string, epicId: string | null) => void;

interface RowProps { task: Task; epics: Task[]; state: State; open: boolean; onOpen: (id: string) => void; move: Move }
function EpicRow({ task, epics, state, open, onOpen, move }: RowProps) {
  const t = useT();
  const { stage, pipeline, agent } = taskRoute(task, state);
  const elsewhere = epics.filter((epic) => epic.id !== task.parent_id).map((epic) => ({ label: t.board.epicInto(epic.title), onClick: () => move(task.id, epic.id) }));
  const out = task.parent_id ? [{ label: t.board.epicOut, onClick: () => move(task.id, null) }] : [];
  return (
    <div className={`epic-row${open ? ' open' : ''}`} draggable onDragStart={(e) => e.dataTransfer.setData(DRAGGED, task.id)}>
      <button type="button" className="epic-row-open" onClick={() => onOpen(task.id)}>
        <StatusMark status={task.status} label={t.status[task.status].title} />
        <span className="epic-row-title" title={task.title}>{task.title}</span>
        <Text type="supporting" color="secondary" maxLines={1}>{stage?.name ?? pipeline?.name ?? agent?.name ?? ''}</Text>
      </button>
      {(elsewhere.length > 0 || out.length > 0) && <DropdownMenu button={{ label: '⋯', 'aria-label': t.board.epicMove, variant: 'ghost', size: 'sm' }} alignment="end" items={[...elsewhere, ...out]} />}
    </div>
  );
}

interface BlockProps { id: string; lit: boolean; folded: boolean; fold: () => void; head: ReactNode; onTake: (taskId: string) => void; children: ReactNode }
function Block({ id, lit, folded, fold, head, onTake, children }: BlockProps) {
  const t = useT();
  const [over, setOver] = useState(false);
  const dropped = (e: DragEvent) => { e.preventDefault(); setOver(false); const taskId = e.dataTransfer.getData(DRAGGED); if (taskId && taskId !== id) onTake(taskId); };
  return (
    <section className={`epic-block${lit ? ' open' : ''}${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={dropped}>
      <div className="epic-head">
        <button type="button" className={`epic-fold${folded ? '' : ' on'}`} aria-expanded={!folded} aria-label={folded ? t.board.epicUnfold : t.board.epicFold} onClick={fold}><span aria-hidden="true">›</span></button>
        {head}
      </div>
      {!folded && children}
    </section>
  );
}

interface Props { project: Project; tasks: Task[]; all: Task[]; state: State; openTask: string | null; onOpen: (id: string) => void; notify: (m: string) => void }
export function Epics({ project, tasks, all, state, openTask, onOpen, notify }: Props) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [folded, setFolded] = useState<string[]>([LOOSE]);
  const failed = (e: Error) => notify(e.message);
  const create = (name: string, more: Partial<Pick<Task, 'kind' | 'parent_id'>>) => api<Task>('/tasks', 'POST', { project_id: project.id, title: name, ...more });
  const add = () => { const name = title.trim(); if (!name) return; setTitle(''); create(name, { kind: 'epic' }).then((made) => onOpen(made.id)).catch(failed); };
  const move: Move = (taskId, epicId) => { api(`/tasks/${taskId}`, 'PATCH', { parent_id: epicId }).catch(failed); };
  const fold = (id: string) => setFolded((now) => (now.includes(id) ? now.filter((one) => one !== id) : [...now, id]));
  const shown = new Set(tasks.map((task) => task.id));
  const narrowed = tasks.length !== all.length;
  const everyEpic = all.filter(isEpic);
  const ownOf = (epicId: string | null) => all.filter((task) => !isEpic(task) && (task.parent_id ?? null) === epicId && (!narrowed || shown.has(task.id) || (epicId !== null && shown.has(epicId))));
  const epics = everyEpic.filter((epic) => shown.has(epic.id) || ownOf(epic.id).length > 0);
  const loose = ownOf(null);
  const rows = (own: Task[]) => own.map((task) => <EpicRow key={task.id} task={task} epics={everyEpic} state={state} open={openTask === task.id} onOpen={onOpen} move={move} />);
  return (
    <div className="epics">
      <input className="tree-search epic-new" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} placeholder={t.board.epicNew} aria-label={t.board.epicNew} />
      {!everyEpic.length && <Text type="supporting" color="secondary">{t.board.epicsEmpty}</Text>}
      {epics.map((epic) => {
        const own = ownOf(epic.id);
        const whole = all.filter((task) => task.parent_id === epic.id);
        const counted = whole.filter((task) => !task.archived);
        const done = counted.filter((task) => task.status === 'done').length;
        const criteria = criteriaOf(epic);
        const head = (
          <>
            <button type="button" className="epic-head-open" onClick={() => onOpen(epic.id)}>
              <StatusMark status={shownState(epic)} label={t.status[shownState(epic)].title} />
              <EpicChip epic={epic} />
            </button>
            {criteria.length > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>{t.board.criteria(criteria.filter((c) => c.done).length, criteria.length)}</Text>}
            <Text type="supporting" color="secondary" hasTabularNumbers>{t.board.epicTasks(done, counted.length)}</Text>
            <progress className="epic-bar" value={done} max={Math.max(counted.length, 1)} aria-label={t.board.epicTasks(done, counted.length)} />
          </>
        );
        return (
          <Block key={epic.id} id={epic.id} lit={openTask === epic.id} folded={folded.includes(epic.id)} fold={() => fold(epic.id)} head={head} onTake={(taskId) => move(taskId, epic.id)}>
            {rows(own)}
            <div className="epic-add"><AddLine label={t.task.epicAdd} hint={t.task.epicAddHint} onAdd={(name) => { create(name, { parent_id: epic.id }).catch(failed); }} /></div>
          </Block>
        );
      })}
      {loose.length > 0 && (
        <Block id={LOOSE} lit={false} folded={folded.includes(LOOSE)} fold={() => fold(LOOSE)} onTake={(taskId) => move(taskId, null)} head={<button type="button" className="epic-head-open" onClick={() => fold(LOOSE)}><Text type="body" color="secondary">{t.board.looseTasks(loose.length)}</Text></button>}>
          {rows(loose)}
        </Block>
      )}
    </div>
  );
}
