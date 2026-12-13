import { useState, type DragEvent, type ReactNode } from 'react';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Text } from '@astryxdesign/core/Text';
import { StatusMark } from '../platform/StatusMark';
import { api, criteriaOf, isStory, taskRoute, type Project, type State, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { AddLine } from './AddLine';

const STORY_PIPS = ['blue', 'orange', 'green', 'yellow', 'red', 'gray'] as const;
export function StoryChip({ story }: { story: Pick<Task, 'id' | 'title'> }) {
  const sum = [...story.id].reduce((n, ch) => n + ch.charCodeAt(0), 0);
  return <span className="story-chip" title={story.title}><span className={`pip pip-${STORY_PIPS[sum % STORY_PIPS.length] ?? 'gray'}`} /><span>{story.title}</span></span>;
}

const LOOSE = 'loose';
const DRAGGED = 'text/plain';
type Move = (taskId: string, storyId: string | null) => void;

interface RowProps { task: Task; stories: Task[]; state: State; open: boolean; onOpen: (id: string) => void; move: Move }
function StoryRow({ task, stories, state, open, onOpen, move }: RowProps) {
  const t = useT();
  const { stage, pipeline, agent } = taskRoute(task, state);
  const elsewhere = stories.filter((story) => story.id !== task.parent_id).map((story) => ({ label: t.board.storyInto(story.title), onClick: () => move(task.id, story.id) }));
  const out = task.parent_id ? [{ label: t.board.storyOut, onClick: () => move(task.id, null) }] : [];
  return (
    <div className={`story-row${open ? ' open' : ''}`} draggable onDragStart={(e) => e.dataTransfer.setData(DRAGGED, task.id)}>
      <button type="button" className="story-row-open" onClick={() => onOpen(task.id)}>
        <StatusMark status={task.status} label={t.status[task.status].title} />
        <span className="story-row-title" title={task.title}>{task.title}</span>
        <Text type="supporting" color="secondary" maxLines={1}>{stage?.name ?? pipeline?.name ?? agent?.name ?? ''}</Text>
      </button>
      {(elsewhere.length > 0 || out.length > 0) && <DropdownMenu button={{ label: '⋯', 'aria-label': t.board.storyMove, variant: 'ghost', size: 'sm' }} alignment="end" items={[...elsewhere, ...out]} />}
    </div>
  );
}

interface BlockProps { id: string; lit: boolean; folded: boolean; fold: () => void; head: ReactNode; onTake: (taskId: string) => void; children: ReactNode }
function Block({ id, lit, folded, fold, head, onTake, children }: BlockProps) {
  const t = useT();
  const [over, setOver] = useState(false);
  const dropped = (e: DragEvent) => { e.preventDefault(); setOver(false); const taskId = e.dataTransfer.getData(DRAGGED); if (taskId && taskId !== id) onTake(taskId); };
  return (
    <section className={`story-block${lit ? ' open' : ''}${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={dropped}>
      <div className="story-head">
        <button type="button" className={`story-fold${folded ? '' : ' on'}`} aria-expanded={!folded} aria-label={folded ? t.board.storyUnfold : t.board.storyFold} onClick={fold}><span aria-hidden="true">›</span></button>
        {head}
      </div>
      {!folded && children}
    </section>
  );
}

interface Props { project: Project; tasks: Task[]; all: Task[]; state: State; openTask: string | null; onOpen: (id: string) => void; notify: (m: string) => void }
export function Stories({ project, tasks, all, state, openTask, onOpen, notify }: Props) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [folded, setFolded] = useState<string[]>([LOOSE]);
  const failed = (e: Error) => notify(e.message);
  const create = (name: string, more: Partial<Pick<Task, 'kind' | 'parent_id'>>) => api<Task>('/tasks', 'POST', { project_id: project.id, title: name, ...more });
  const add = () => { const name = title.trim(); if (!name) return; setTitle(''); create(name, { kind: 'story' }).then((made) => onOpen(made.id)).catch(failed); };
  const move: Move = (taskId, storyId) => { api(`/tasks/${taskId}`, 'PATCH', { parent_id: storyId }).catch(failed); };
  const fold = (id: string) => setFolded((now) => (now.includes(id) ? now.filter((one) => one !== id) : [...now, id]));
  const shown = new Set(tasks.map((task) => task.id));
  const narrowed = tasks.length !== all.length;
  const everyStory = all.filter(isStory);
  const ownOf = (storyId: string | null) => all.filter((task) => !isStory(task) && (task.parent_id ?? null) === storyId && (!narrowed || shown.has(task.id) || (storyId !== null && shown.has(storyId))));
  const stories = everyStory.filter((story) => shown.has(story.id) || ownOf(story.id).length > 0);
  const loose = ownOf(null);
  const rows = (own: Task[]) => own.map((task) => <StoryRow key={task.id} task={task} stories={everyStory} state={state} open={openTask === task.id} onOpen={onOpen} move={move} />);
  return (
    <div className="stories">
      <input className="tree-search story-new" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} placeholder={t.board.storyNew} aria-label={t.board.storyNew} />
      {!everyStory.length && <Text type="supporting" color="secondary">{t.board.storiesEmpty}</Text>}
      {stories.map((story) => {
        const own = ownOf(story.id);
        const whole = all.filter((task) => task.parent_id === story.id);
        const done = whole.filter((task) => task.status === 'done').length;
        const criteria = criteriaOf(story);
        const head = (
          <>
            <button type="button" className="story-head-open" onClick={() => onOpen(story.id)}>
              <StatusMark status={story.status} label={t.status[story.status].title} />
              <StoryChip story={story} />
            </button>
            {criteria.length > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>{t.board.criteria(criteria.filter((c) => c.done).length, criteria.length)}</Text>}
            <Text type="supporting" color="secondary" hasTabularNumbers>{t.board.storyTasks(done, whole.length)}</Text>
            <progress className="story-bar" value={done} max={Math.max(whole.length, 1)} aria-label={t.board.storyTasks(done, whole.length)} />
          </>
        );
        return (
          <Block key={story.id} id={story.id} lit={openTask === story.id} folded={folded.includes(story.id)} fold={() => fold(story.id)} head={head} onTake={(taskId) => move(taskId, story.id)}>
            {rows(own)}
            <div className="story-add"><AddLine label={t.task.storyAdd} hint={t.task.storyAddHint} onAdd={(name) => { create(name, { parent_id: story.id }).catch(failed); }} /></div>
          </Block>
        );
      })}
      {loose.length > 0 && (
        <Block id={LOOSE} lit={false} folded={folded.includes(LOOSE)} fold={() => fold(LOOSE)} onTake={(taskId) => move(taskId, null)} head={<button type="button" className="story-head-open" onClick={() => fold(LOOSE)}><Text type="body" color="secondary">{t.board.looseTasks(loose.length)}</Text></button>}>
          {rows(loose)}
        </Block>
      )}
    </div>
  );
}
