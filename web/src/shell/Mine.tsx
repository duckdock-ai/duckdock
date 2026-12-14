import { isMoving } from '../../../server/src/shapes/progress.shared';
import { useNow } from '../platform/clock';
import { useState, type ReactNode } from 'react';
import { NavIcon } from '../platform/icons';
import { taskMark } from '../tasks/shownTasks';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api, reportOf, tellTask, type State, type Task, type WaitKind } from '../platform/api';
import { Lane } from '../tasks/Lane';
import { useMergeState } from '../tasks/MergeNote';
import { AcceptNotes, useAcceptLabel } from '../tasks/Acceptance';
import { Account } from '../tasks/TaskPanel';
import { useT } from '../platform/i18n';
import { hold, useSending } from '../platform/held';
import { Improvements } from './Improvements';
import { KnowledgeWaiting, useWaitingPages } from './KnowledgeWaiting';
import { DigestCard } from './Digest';
import { PullsWaiting, usePullWaits } from '../projects/PullRequests';
import { showTask, showView } from '../platform/route';
import { AskList, usePermissions } from '../platform/AskCard';

const RECENT_MS = 604_800_000;
const RECENT_TICK_MS = 3_600_000;
const RECENT_SHOWN = 12;

const WAIT_ACTIONS: Record<WaitKind, { again: boolean; tone: 'purple' | 'orange' | 'red' | 'blue' }> = {
  question: { again: false, tone: 'blue' },
  stopped: { again: true, tone: 'red' },
  held: { again: false, tone: 'orange' },
  accept: { again: false, tone: 'purple' },
  start: { again: true, tone: 'blue' },
};
const URGENCY = Object.keys(WAIT_ACTIONS);
const urgency = (task: Task) => URGENCY.indexOf(task.waiting?.kind ?? '');

export type Scope = 'mine' | 'team';
const concerns = (task: Task, me: string | null, scope: Scope): boolean => {
  if (!me || scope === 'team') return true;
  if (task.waiting) return !task.waiting.people.length || task.waiting.people.includes(me);
  return !task.author || task.author === me;
};

export const waitingOnMe = (tasks: Task[], me: string | null): number => tasks.filter((task) => !task.archived && task.kind !== 'story' && task.waiting && concerns(task, me, 'mine')).length;

interface CardProps { task: Task; isFirst: boolean; isOpen: boolean; onOpen: (id: string) => void; notify: (m: string) => void }

const gist = (task: Task): string => { const { held, work } = reportOf(task); return (held?.text ?? work?.summary ?? '').replace(/\s+/g, ' ').trim(); };

function NeedCard({ task, isFirst, isOpen, onOpen, notify }: CardProps) {
  const t = useT();
  const kind = task.waiting?.kind ?? 'accept';
  const actions = { ...WAIT_ACTIONS[kind], accept: task.decides === true };
  const words = t.mine.kinds[kind];
  const merge = useMergeState(task);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const act = (call: Promise<unknown>) => { setBusy(true); call.then(() => setText('')).catch((e: Error) => notify(e.message)).finally(() => setBusy(false)); };
  const conflicts = (merge?.conflicts.length ?? 0) > 0;
  const accept = () => act(hold(t.common.accepting(task.title), () => api(`/tasks/${task.id}/approve`, 'POST')));
  const again = () => act(api(`/tasks/${task.id}`, 'PATCH', { status: 'ready' }));
  const sending = useSending(busy);
  const acceptLabel = useAcceptLabel(task, sending);
  const replyLabel = (actions.accept && task.return_label) || words.reply;

  return (
    <details className={`ask-card ${kind}${isOpen ? ' open' : ''}`} open={isFirst} {...taskMark(task.id)}>
      <summary className="ask-card-head">
        <Badge variant={actions.tone} label={words.title} />
        <span className="ask-card-title"><Text weight="semibold" maxLines={1}>{task.title}</Text></span>
        {task.author_name && <Text type="supporting" color="secondary">{t.mine.postedBy(task.author_name)}</Text>}
        <span className="ask-card-quick" onClick={(e) => e.preventDefault()}>
          {actions.accept && merge && !conflicts && <Button size="sm" isDisabled={busy} label={acceptLabel} onClick={accept} />}
          {actions.again && <Button size="sm" isDisabled={busy} label={kind === 'start' ? t.mine.startNow : t.dispatch.runAgain} onClick={again} />}
          <button type="button" className="icon-btn tip" aria-label={t.mine.details} onClick={() => onOpen(task.id)}><NavIcon name="openAside" /></button>
        </span>
        <span className="ask-card-gist"><Text type="supporting" color="secondary" maxLines={1}>{gist(task)}</Text></span>
      </summary>
      <div className="ask-card-body">
        <Account task={task} notify={notify} />
        {actions.accept && <AcceptNotes task={task} merge={merge} />}
        <TextArea label={words.reply} isLabelHidden placeholder={words.placeholder} value={text} onChange={setText} rows={2} />
        <footer className="ask-card-foot">
          {actions.accept && <Button variant="primary" size="sm" isDisabled={busy} label={acceptLabel} onClick={accept} />}
          <Button variant={actions.accept ? 'secondary' : 'primary'} size="sm" isDisabled={busy || !text.trim()} label={replyLabel} onClick={() => act(tellTask(task, text.trim()))} />
          {actions.again && <Button size="sm" isDisabled={busy} label={kind === 'start' ? t.mine.startNow : t.dispatch.runAgain} onClick={again} />}
        </footer>
      </div>
    </details>
  );
}

interface Props {
  tasks: Task[]; state: State; openTask: string | null;
  me: string | null; before?: ReactNode; projectId: string;
  onOpen: (id: string) => void; notify: (m: string) => void;
}

export function Mine({ tasks, state, openTask, me, before, projectId, onOpen, notify }: Props) {
  const t = useT();
  const [scope, setScope] = useState<Scope>('mine');
  const own = tasks.filter((task) => task.kind !== 'story' && concerns(task, me, scope));
  const needs = own.filter((task) => task.waiting).sort((a, b) => urgency(a) - urgency(b) || a.updated - b.updated);
  const going = own.filter((task) => isMoving(task.status)).sort((a, b) => Number(b.status === 'running') - Number(a.status === 'running') || a.updated - b.updated);
  const pages = useWaitingPages(projectId);
  const pulls = usePullWaits(projectId);
  const questions = (usePermissions(projectId)?.open ?? []).filter((ask) => !ask.task_id && (!me || !ask.person || ask.person === me || scope === 'team'));
  const waits = needs.length + pages.length + pulls.length + questions.length;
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
