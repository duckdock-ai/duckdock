import { isMoving } from '../../../server/src/shapes/progress.shared';
import { useNow } from '../platform/clock';
import { useEffect, useState, type ReactNode } from 'react';
import { taskMark } from '../tasks/shownTasks';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { type Project, type State, type Task } from '../platform/api';
import { Lane } from '../tasks/Lane';
import { tasksSignature } from './tasksSignature';
import { NeedCard } from '../tasks/NeedCard';
import { ReadyBatch, useReadyTogether } from './ReadyBatch';
import { Hint, useHint } from '../platform/Hint';
import { useDraft } from '../platform/drafts';
import { queueWaitOf } from '../../../server/src/shapes/queueWait.shared';
import { useWaitReason } from '../tasks/waitReason';
import { useT, type Dict } from '../platform/i18n';
import { Improvements, openProposals, useProposals } from './Improvements';
import { Problems, useProblems } from './Problems';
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
import { concerns, type Scope } from '../../../server/src/notify/projectState.shared';
import { setAcross, useAcross } from '../platform/across';
import { AcrossSwitch } from './AcrossSwitch';
import { ProjectGlyph } from './ProjectGlyph';
import { ProjectBadge } from '../platform/projectBadge';
import { MadeChips } from '../chat/LiveRefs';
import { useTaskOutputs } from '../chat/taskOutputs';
import { tasksForMe } from '../../../server/src/notify/projectState.shared';
import { useToldFailure } from '../platform/lists';

const RECENT_MS = 604_800_000;
const RECENT_TICK_MS = 3_600_000;
const RECENT_SHOWN = 12;


function useWaiting(tasks: Task[], me: string | null, projectId: string, scope: Scope) {
  const { isSnoozed } = useSnoozes();
  const own = tasks.filter((task) => task.kind !== 'epic' && concerns(task, me, scope));
  const needs = tasksForMe(tasks, me, scope, isSnoozed);
  const pages = useWaitingPages(projectId).filter((page) => !isSnoozed('page', page.id));
  const pulls = usePullWaits(projectId).filter((wait) => !isSnoozed('pull', wait.pull.id, wait.kind));
  const questions = (usePermissions(projectId)?.open ?? []).filter((ask) => !ask.task_id && !isSnoozed('ask', ask.id) && (!me || !ask.person || ask.person === me || scope === 'team'));
  const signature = tasksSignature(tasks, projectId);
  const proposals = useProposals(projectId, signature);
  const problems = useProblems(projectId, signature);
  return { own, needs, pages, pulls, questions, proposals, problems, waits: needs.length + pages.length + pulls.length + questions.length + openProposals(proposals.items) + problems.groups.length };
}

export const useWaitTotal = (tasks: Task[], me: string | null, projectId: string): number => useWaiting(tasks, me, projectId, 'mine').waits;

export function useForMe(tasks: Task[], me: string | null, projectId: string, notify: (m: string) => void, scope: Scope = 'mine') {
  const waiting = useWaiting(tasks, me, projectId, scope);
  useToldFailure(waiting.proposals.failure, notify);
  useToldFailure(waiting.problems.failure, notify);
  return waiting;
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
        return project ? <button key={one.project_id} type="button" className="link" onClick={() => setAcross('mine', true)}>{t.mine.waitingIn(project.name, one.waiting)}</button> : null;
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

interface Waits { project: Project; tasks: Task[]; state: State; me: string | null; scope: Scope; openTask: string | null; onOpen: (id: string) => void; onCount: (project: string, waits: number) => void; notify: (m: string) => void }
function ProjectWaits({ project, tasks, state, me, scope, openTask, onOpen, onCount, notify }: Waits) {
  const { needs, pages, pulls, questions, proposals, problems, waits } = useForMe(tasks, me, project.id, notify, scope);
  useEffect(() => onCount(project.id, waits), [onCount, project.id, waits]);
  if (!waits) return null;
  return (
    <section className="mine-part mine-project" aria-label={project.name}>
      <header><span className="mine-project-name"><ProjectGlyph project={project} /><Text weight="semibold">{project.name}</Text></span><Text color="secondary" hasTabularNumbers>{waits}</Text></header>
      {questions.length > 0 && <AskList asks={questions} notify={notify} />}
      <NeedCards needs={needs} projectId={project.id} openTask={openTask} onOpen={onOpen} notify={notify} />
      <PullsWaiting projectId={project.id} waits={pulls} onOpenTask={onOpen} notify={notify} />
      <KnowledgeWaiting projectId={project.id} pages={pages} notify={notify} />
      <Problems problems={problems} projectId={project.id} state={state} onOpen={onOpen} notify={notify} />
      {openProposals(proposals.items) > 0 && <Improvements proposals={proposals} projectId={project.id} state={state} onOpen={onOpen} notify={notify} />}
    </section>
  );
}

function NeedCards({ needs, projectId, openTask, onOpen, notify }: { needs: Task[]; projectId: string; openTask: string | null; onOpen: (id: string) => void; notify: (m: string) => void }) {
  const { tasks: together, apart } = useReadyTogether(projectId, needs, notify);
  const first = needs.findIndex((task) => together.includes(task));
  const card = (task: Task) => <NeedCard key={task.id} task={task} isOpen={openTask === task.id} apart={task.waiting?.kind === 'accept' ? apart[task.id] : undefined} onOpen={onOpen} notify={notify} />;
  if (first < 0) return <>{needs.map(card)}</>;
  const single = needs.filter((task) => !together.includes(task));
  const before = needs.slice(0, first).filter((task) => !together.includes(task));
  return (
    <>
      {before.map(card)}
      <ReadyBatch tasks={together} projectId={projectId} openTask={openTask} onOpen={onOpen} notify={notify} />
      {single.slice(before.length).map(card)}
    </>
  );
}

const TASK_WAITS = ['needs', 'overlap'];
const waitsForTasks = (task: Task) => TASK_WAITS.includes(queueWaitOf(task)?.kind ?? '');
function AfterRow({ task, isOpen, onOpen }: { task: Task; isOpen: boolean; onOpen: (id: string) => void }) {
  const why = useWaitReason(task);
  return (
    <li {...taskMark(task.id)}>
      <button aria-current={isOpen ? 'true' : undefined} title={task.title} onClick={() => onOpen(task.id)}>
        <Text maxLines={1}>{task.title}</Text>
        {why && <Text type="supporting" color="secondary" maxLines={1}>{why}</Text>}
      </button>
    </li>
  );
}

const useDraftWaits = (projectId: string): number => { const draft = useDraft(); return draft && !draft.done && draft.project_id === projectId ? 1 : 0; };
function movingOf(own: Task[]): { going: Task[]; after: Task[] } {
  const moving = own.filter((task) => isMoving(task.status)).sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || a.updated - b.updated);
  return { going: moving.filter((task) => !waitsForTasks(task)), after: moving.filter(waitsForTasks) };
}

const hereHeading = (t: Dict, waits: number, elsewhere: number) => (waits ? t.mine.heading(waits) : elsewhere ? t.mine.headingElsewhere(elsewhere) : t.mine.headingClear);

interface NeedsProps { needs: Task[]; waits: number; hint: { shown: boolean; dismiss: () => void }; empty: string; state: State; me: string | null; projectId: string; openTask: string | null; onOpen: (id: string) => void; notify: (m: string) => void }
function Needs({ needs, waits, hint, empty, state, me, projectId, openTask, onOpen, notify }: NeedsProps) {
  const t = useT();
  if (!needs.length && waits && !hint.shown) return null;
  return (
    <section className="mine-part" aria-label={t.mine.needs}>
      {!waits && <Text color="secondary">{empty}</Text>}
      {!waits && <ElsewhereWaiting state={state} me={me} projectId={projectId} />}
      {hint.shown && <Hint id="waiting" onDismiss={hint.dismiss} />}
      <NeedCards needs={needs} projectId={projectId} openTask={openTask} onOpen={onOpen} notify={notify} />
    </section>
  );
}

const acrossHeading = (t: Dict, waits: number) => (waits ? t.across.mineHeading(waits) : t.across.mineClear);

export function useWaitCounts(): [number, (project: string, waits: number) => void, Record<string, number>] {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [onCount] = useState(() => (project: string, waits: number) => setCounts((now) => (now[project] === waits ? now : { ...now, [project]: waits })));
  return [Object.values(counts).reduce((sum, n) => sum + n, 0), onCount, counts];
}

export function WaitCount({ tasks, me, projectId, onCount }: { tasks: Task[]; me: string | null; projectId: string; onCount: (project: string, waits: number) => void }) {
  const waits = useWaitTotal(tasks, me, projectId);
  useEffect(() => onCount(projectId, waits), [onCount, projectId, waits]);
  return null;
}

function AllWaits({ state, me, scope, projectId, openTask, onOpen, onCount, notify }: Omit<Waits, 'project' | 'tasks'> & { projectId: string }) {
  const projects = [...state.projects].sort((a, b) => Number(b.id === projectId) - Number(a.id === projectId));
  const live = state.tasks.filter((task) => !task.archived);
  return (
    <>
      {projects.map((project) => <ProjectWaits key={project.id} project={project} tasks={live.filter((task) => task.project_id === project.id)} state={state} me={me} scope={scope} openTask={openTask} onOpen={onOpen} onCount={onCount} notify={notify} />)}
    </>
  );
}

export function Mine({ tasks, state, openTask, me, before, projectId, onOpen, notify }: Props) {
  const t = useT();
  const [scope, setScope] = useState<Scope>('mine');
  const several = state.projects.length > 1;
  const across = useAcross('mine') && several;
  const shown = across ? state.tasks.filter((task) => !task.archived) : tasks;
  const { own, needs, pages, pulls, questions, proposals, problems, waits: tasksWait } = useForMe(shown, me, projectId, notify, scope);
  const waits = tasksWait + useDraftWaits(projectId);
  const hint = useHint('waiting', needs.length > 0);
  const [acrossWaits, onCount] = useWaitCounts();
  const { going, after } = movingOf(own);
  const now = useNow(RECENT_TICK_MS);
  const elsewhere = waitingElsewhere(useAwakeTasks(state.tasks), me, projectId).reduce((sum, one) => sum + one.waiting, 0);
  const recent = own.filter((task) => task.status === 'done' && now - task.updated < RECENT_MS).sort((a, b) => b.updated - a.updated).slice(0, RECENT_SHOWN);
  const madeBy = useTaskOutputs(recent, notify);

  return (
    <main className="mine">
      {before}
      <header className="mine-top">
        <Text size="xl" weight="semibold">{across ? acrossHeading(t, acrossWaits) : hereHeading(t, waits, elsewhere)}</Text>
        <span className="spacer" />
        {several && <AcrossSwitch view="mine" />}
        {me && (
          <SegmentedControl label={t.mine.scope} size="sm" value={scope} onChange={(v) => setScope(v === 'team' ? 'team' : 'mine')}>
            <SegmentedControlItem value="mine" label={t.mine.scopeMine} />
            <SegmentedControlItem value="team" label={t.mine.scopeTeam} />
          </SegmentedControl>
        )}
      </header>

      {across && <AllWaits state={state} me={me} scope={scope} projectId={projectId} openTask={openTask} onOpen={onOpen} onCount={onCount} notify={notify} />}

      {!across && questions.length > 0 && (
        <section className="mine-part" aria-label={t.asks.forMe}>
          <header><Text weight="semibold">{t.asks.forMe}</Text><Text color="secondary" hasTabularNumbers>{questions.length}</Text></header>
          <AskList asks={questions} notify={notify} />
        </section>
      )}

      {!across && <Needs needs={needs} waits={waits} hint={hint} empty={tasks.length ? t.mine.needsEmpty : t.mine.empty} state={state} me={me} projectId={projectId} openTask={openTask} onOpen={onOpen} notify={notify} />}

      {!across && <PullsWaiting projectId={projectId} waits={pulls} onOpenTask={onOpen} notify={notify} />}

      {!across && <KnowledgeWaiting projectId={projectId} pages={pages} notify={notify} />}

      {!across && <Problems problems={problems} projectId={projectId} state={state} onOpen={onOpen} notify={notify} />}

      {!across && <Improvements proposals={proposals} projectId={projectId} state={state} onOpen={onOpen} notify={notify} />}

      <SnoozedList onOpen={onOpen} notify={notify} />

      {going.length > 0 && (
        <section className="mine-part" aria-label={t.mine.going}>
          <header><Text weight="semibold">{t.mine.going}</Text><Text color="secondary" hasTabularNumbers>{going.length}</Text></header>
          {going.map((task) => <Lane key={task.id} task={task} state={state} isOpen={openTask === task.id} onOpen={onOpen} notify={notify} />)}
        </section>
      )}

      {after.length > 0 && (
        <section className="mine-part" aria-label={t.mine.after}>
          <header><Text weight="semibold">{t.mine.after}</Text><Text color="secondary" hasTabularNumbers>{after.length}</Text></header>
          <ul className="mine-recent mine-after">{after.map((task) => <AfterRow key={task.id} task={task} isOpen={openTask === task.id} onOpen={onOpen} />)}</ul>
        </section>
      )}

      {recent.length > 0 && (
        <section className="mine-part" aria-label={t.mine.recent}>
          <header><Text weight="semibold">{t.mine.recent}</Text><Text color="secondary" hasTabularNumbers>{recent.length}</Text></header>
          <ul className="mine-recent">
            {recent.map((task) => (
              <li key={task.id} {...taskMark(task.id)}>
                <button aria-current={openTask === task.id ? 'true' : undefined} title={task.title} onClick={() => onOpen(task.id)}>
                  <span aria-hidden="true">✓</span>
                  <Text maxLines={2}>{task.title}</Text>
                  {task.author_name && <Text type="supporting" color="secondary">{task.author_name}</Text>}
                  {across && <ProjectBadge id={task.project_id} home="" />}
                </button>
                <MadeChips made={madeBy(task.id)} projectId={task.project_id} copy={task.worktree ? task.id : ''} />
                <WhereChip task={task} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
