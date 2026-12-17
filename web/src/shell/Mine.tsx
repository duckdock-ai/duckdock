import { isMoving } from '../../../server/src/shapes/progress.shared';
import { useNow } from '../platform/clock';
import { useState, type ReactNode } from 'react';
import { taskMark } from '../tasks/shownTasks';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { type State, type Task } from '../platform/api';
import { Lane } from '../tasks/Lane';
import { NeedCard, WAIT_ACTIONS } from '../tasks/NeedCard';
import { useT } from '../platform/i18n';
import { Improvements } from './Improvements';
import { Problems } from './Problems';
import { KnowledgeWaiting, useWaitingPages } from './KnowledgeWaiting';
import { DigestCard } from './Digest';
import { PullsWaiting, usePullWaits } from '../projects/PullRequests';
import { showTask, showView } from '../platform/route';
import { AskList, usePermissions } from '../platform/AskCard';

const RECENT_MS = 604_800_000;
const RECENT_TICK_MS = 3_600_000;
const RECENT_SHOWN = 12;

const URGENCY = Object.keys(WAIT_ACTIONS);
const urgency = (task: Task) => URGENCY.indexOf(task.waiting?.kind ?? '');

export type Scope = 'mine' | 'team';
const concerns = (task: Task, me: string | null, scope: Scope): boolean => {
  if (!me || scope === 'team') return true;
  if (task.waiting) return !task.waiting.people.length || task.waiting.people.includes(me);
  return !task.author || task.author === me;
};

export function useForMe(tasks: Task[], me: string | null, projectId: string, scope: Scope = 'mine') {
  const own = tasks.filter((task) => task.kind !== 'epic' && concerns(task, me, scope));
  const needs = own.filter((task) => task.waiting).sort((a, b) => urgency(a) - urgency(b) || a.updated - b.updated);
  const pages = useWaitingPages(projectId);
  const pulls = usePullWaits(projectId);
  const questions = (usePermissions(projectId)?.open ?? []).filter((ask) => !ask.task_id && (!me || !ask.person || ask.person === me || scope === 'team'));
  return { own, needs, pages, pulls, questions, waits: needs.length + pages.length + pulls.length + questions.length };
}

export const waitingOnMe = (tasks: Task[], me: string | null): number => tasks.filter((task) => !task.archived && task.kind !== 'epic' && task.waiting && concerns(task, me, 'mine')).length;

interface Props {
  tasks: Task[]; state: State; openTask: string | null;
  me: string | null; before?: ReactNode; projectId: string;
  onOpen: (id: string) => void; notify: (m: string) => void;
}

export function Mine({ tasks, state, openTask, me, before, projectId, onOpen, notify }: Props) {
  const t = useT();
  const [scope, setScope] = useState<Scope>('mine');
  const { own, needs, pages, pulls, questions, waits } = useForMe(tasks, me, projectId, scope);
  const going = own.filter((task) => isMoving(task.status)).sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || a.updated - b.updated);
  const now = useNow(RECENT_TICK_MS);
  const recent = own.filter((task) => task.status === 'done' && now - task.updated < RECENT_MS).sort((a, b) => b.updated - a.updated).slice(0, RECENT_SHOWN);

  return (
    <main className="mine">
      {before}
      <header className="mine-top">
        <Text size="xl" weight="semibold">{waits ? t.mine.heading(waits) : t.mine.headingClear}</Text>
        <span className="spacer" />
        {me && (
          <SegmentedControl label={t.mine.scope} size="sm" value={scope} onChange={(v) => setScope(v === 'team' ? 'team' : 'mine')}>
            <SegmentedControlItem value="mine" label={t.mine.scopeMine} />
            <SegmentedControlItem value="team" label={t.mine.scopeTeam} />
          </SegmentedControl>
        )}
      </header>

      <DigestCard here={projectId} onOpen={(ref) => (ref.project_id === projectId ? onOpen(ref.id) : showTask(ref.project_id, ref.id))} onWeek={() => showView('week')} notify={notify} />

      {questions.length > 0 && (
        <section className="mine-part" aria-label={t.asks.forMe}>
          <header><Text weight="semibold">{t.asks.forMe}</Text><Text color="secondary" hasTabularNumbers>{questions.length}</Text></header>
          <AskList asks={questions} notify={notify} />
        </section>
      )}

      <section className="mine-part" aria-label={t.mine.needs}>
        {!waits && <Text color="secondary">{tasks.length ? t.mine.needsEmpty : t.mine.empty}</Text>}
        {needs.map((task, i) => <NeedCard key={task.id} task={task} isFirst={i === 0} isOpen={openTask === task.id} onOpen={onOpen} notify={notify} />)}
      </section>

      <PullsWaiting projectId={projectId} waits={pulls} onOpenTask={onOpen} notify={notify} />

      <KnowledgeWaiting projectId={projectId} pages={pages} notify={notify} />

      <Problems projectId={projectId} state={state} onOpen={onOpen} notify={notify} />

      <Improvements projectId={projectId} state={state} onOpen={onOpen} notify={notify} />

      {going.length > 0 && (
        <section className="mine-part" aria-label={t.mine.going}>
          <header><Text weight="semibold">{t.mine.going}</Text><Text color="secondary" hasTabularNumbers>{going.length}</Text></header>
          {going.map((task) => <Lane key={task.id} task={task} state={state} isOpen={openTask === task.id} onOpen={onOpen} notify={notify} />)}
        </section>
      )}

      {recent.length > 0 && (
        <section className="mine-part" aria-label={t.mine.recent}>
          <header><Text weight="semibold">{t.mine.recent}</Text><Text color="secondary" hasTabularNumbers>{recent.length}</Text></header>
          <ul className="mine-recent">
            {recent.map((task) => (
              <li key={task.id} {...taskMark(task.id)}>
                <button aria-current={openTask === task.id ? 'true' : undefined} onClick={() => onOpen(task.id)}>
                  <span aria-hidden="true">✓</span>
                  <Text maxLines={1}>{task.title}</Text>
                  {task.author_name && <Text type="supporting" color="secondary">{task.author_name}</Text>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
