import { isMoving } from '../../../server/src/shapes/progress.shared';
import { useNow } from '../platform/clock';
import { useState, type ReactNode } from 'react';
import { taskMark } from '../tasks/shownTasks';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { type State, type Task } from '../platform/api';
import { Lane } from '../tasks/Lane';
import { NeedCard, WAIT_ACTIONS } from '../tasks/NeedCard';
import { Hint, useHint } from '../platform/Hint';
import { useT } from '../platform/i18n';
import { Improvements } from './Improvements';
import { Problems } from './Problems';
import { KnowledgeWaiting, useWaitingPages } from './KnowledgeWaiting';
import { PullsWaiting, usePullWaits } from '../projects/PullRequests';
import { AskList, usePermissions } from '../platform/AskCard';
import { whereResult } from '../../../server/src/platform/whereResult.shared';
import type { PullState } from '../../../server/src/shapes/pulls.shared';
import { NavIcon, type IconName } from '../platform/icons';

const PULL_ICONS: Record<PullState, IconName> = { open: 'pullOpen', draft: 'pullDraft', merged: 'pullMerged', closed: 'pullClosed' };
import { useSnoozes } from '../platform/snoozes';
import { SnoozedList } from './SnoozedList';
import { waitingElsewhere } from '../../../server/src/notify/projectState.shared';
import { useAwakeTasks } from '../platform/snoozes';
import { showProjectView } from '../platform/route';
import { concerns, type Scope } from '../../../server/src/notify/projectState.shared';

const RECENT_MS = 604_800_000;
const RECENT_TICK_MS = 3_600_000;
const RECENT_SHOWN = 12;

const URGENCY = Object.keys(WAIT_ACTIONS);
const urgency = (task: Task) => URGENCY.indexOf(task.waiting?.kind ?? '');

export function useForMe(tasks: Task[], me: string | null, projectId: string, scope: Scope = 'mine') {
  const { isSnoozed } = useSnoozes();
  const own = tasks.filter((task) => task.kind !== 'epic' && concerns(task, me, scope));
  const needs = own.filter((task) => task.waiting && !isSnoozed('task', task.id, task.waiting.kind)).sort((a, b) => urgency(a) - urgency(b) || a.updated - b.updated);
  const pages = useWaitingPages(projectId).filter((page) => !isSnoozed('page', page.id));
  const pulls = usePullWaits(projectId).filter((wait) => !isSnoozed('pull', wait.pull.id, wait.kind));
  const questions = (usePermissions(projectId)?.open ?? []).filter((ask) => !ask.task_id && !isSnoozed('ask', ask.id) && (!me || !ask.person || ask.person === me || scope === 'team'));
  return { own, needs, pages, pulls, questions, waits: needs.length + pages.length + pulls.length + questions.length };
}

interface Props {
  tasks: Task[]; state: State; openTask: string | null;
  me: string | null; before?: ReactNode; projectId: string;
  onOpen: (id: string) => void; notify: (m: string) => void;
}

function ElsewhereWaiting({ state, me, projectId }: { state: State; me: string | null; projectId: string }) {
  const t = useT();
  const others = waitingElsewhere(useAwakeTasks(state.tasks), me, projectId);
  if (!others.length) return null;
  return (
    <p className="mine-elsewhere">
      {others.map((one) => {
        const project = state.projects.find((p) => p.id === one.project_id);
        return project ? <button key={one.project_id} type="button" className="link" onClick={() => showProjectView(one.project_id, 'mine')}>{t.mine.waitingIn(project.name, one.waiting)}</button> : null;
      })}
    </p>
  );
}

function WhereChip({ task }: { task: Task }) {
  const t = useT();
  const where = whereResult(task);
  if (!where) return null;
  const words = t.mine.where;
  if (where.kind === 'pull') {
    return (
      <a className={`where-chip pull ${where.state}`} href={where.url} target="_blank" rel="noreferrer" title={words.pullTitle(where.number)}>
        <NavIcon name={PULL_ICONS[where.state]} /><span>#{where.number}</span><span className="where-state">{[t.pulls.states[where.state], where.checks ? t.pulls.checks[where.checks] : ''].filter(Boolean).join(' · ')}</span>
      </a>
    );
  }
  if (where.kind === 'merged') return <span className="where-chip merged"><NavIcon name="check" /><span>{words.merged(where.into, where.files)}</span></span>;
  return <span className="where-chip branch" title={where.branch}><NavIcon name="branch" /><code>{where.branch}</code></span>;
}

export function Mine({ tasks, state, openTask, me, before, projectId, onOpen, notify }: Props) {
  const t = useT();
  const [scope, setScope] = useState<Scope>('mine');
  const { own, needs, pages, pulls, questions, waits } = useForMe(tasks, me, projectId, scope);
  const hint = useHint('waiting', needs.length > 0);
  const going = own.filter((task) => isMoving(task.status)).sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || a.updated - b.updated);
  const now = useNow(RECENT_TICK_MS);
  const elsewhere = waitingElsewhere(useAwakeTasks(state.tasks), me, projectId).reduce((sum, one) => sum + one.waiting, 0);
  const recent = own.filter((task) => task.status === 'done' && now - task.updated < RECENT_MS).sort((a, b) => b.updated - a.updated).slice(0, RECENT_SHOWN);

  return (
    <main className="mine">
      {before}
      <header className="mine-top">
        <Text size="xl" weight="semibold">{waits ? t.mine.heading(waits) : elsewhere ? t.mine.headingElsewhere(elsewhere) : t.mine.headingClear}</Text>
        <span className="spacer" />
        {me && (
          <SegmentedControl label={t.mine.scope} size="sm" value={scope} onChange={(v) => setScope(v === 'team' ? 'team' : 'mine')}>
            <SegmentedControlItem value="mine" label={t.mine.scopeMine} />
            <SegmentedControlItem value="team" label={t.mine.scopeTeam} />
          </SegmentedControl>
        )}
      </header>

      {questions.length > 0 && (
        <section className="mine-part" aria-label={t.asks.forMe}>
          <header><Text weight="semibold">{t.asks.forMe}</Text><Text color="secondary" hasTabularNumbers>{questions.length}</Text></header>
          <AskList asks={questions} notify={notify} />
        </section>
      )}

      <section className="mine-part" aria-label={t.mine.needs}>
        {!waits && <Text color="secondary">{tasks.length ? t.mine.needsEmpty : t.mine.empty}</Text>}
        {!waits && <ElsewhereWaiting state={state} me={me} projectId={projectId} />}
        {hint.shown && <Hint id="waiting" onDismiss={hint.dismiss} />}
        {needs.map((task, i) => <NeedCard key={task.id} task={task} isFirst={i === 0} isOpen={openTask === task.id} onOpen={onOpen} notify={notify} />)}
      </section>

      <PullsWaiting projectId={projectId} waits={pulls} onOpenTask={onOpen} notify={notify} />

      <KnowledgeWaiting projectId={projectId} pages={pages} notify={notify} />

      <Problems projectId={projectId} state={state} onOpen={onOpen} notify={notify} />

      <Improvements projectId={projectId} state={state} onOpen={onOpen} notify={notify} />

      <SnoozedList onOpen={onOpen} notify={notify} />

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
                <WhereChip task={task} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
