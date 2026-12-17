import { isMoving } from '../../../server/src/shapes/progress.shared';
import { useNow } from '../platform/clock';
import { useRef, useState, type ReactNode } from 'react';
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
import { ReasonForm } from '../tasks/DecisionBar';
import { GateLine } from '../tasks/GateLine';
import { isHeld, reasonOf } from '../tasks/decision';
import { Account } from '../tasks/TaskPanel';
import { useT } from '../platform/i18n';
import { sendingAccept } from '../platform/held';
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

const WAIT_ACTIONS: Record<WaitKind, { again: boolean; tone: 'purple' | 'orange' | 'red' | 'blue' }> = {
  repeated: { again: true, tone: 'red' },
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

export function useForMe(tasks: Task[], me: string | null, projectId: string, scope: Scope = 'mine') {
  const own = tasks.filter((task) => task.kind !== 'epic' && concerns(task, me, scope));
  const needs = own.filter((task) => task.waiting).sort((a, b) => urgency(a) - urgency(b) || a.updated - b.updated);
  const pages = useWaitingPages(projectId);
  const pulls = usePullWaits(projectId);
  const questions = (usePermissions(projectId)?.open ?? []).filter((ask) => !ask.task_id && (!me || !ask.person || ask.person === me || scope === 'team'));
  return { own, needs, pages, pulls, questions, waits: needs.length + pages.length + pulls.length + questions.length };
}

export const waitingOnMe = (tasks: Task[], me: string | null): number => tasks.filter((task) => !task.archived && task.kind !== 'epic' && task.waiting && concerns(task, me, 'mine')).length;

interface CardProps { task: Task; isFirst: boolean; isOpen: boolean; onOpen: (id: string) => void; notify: (m: string) => void }

const gist = (task: Task): string => { const { held, work } = reportOf(task); return (held?.text ?? work?.summary ?? '').replace(/\s+/g, ' ').trim(); };

interface Accepting { held: boolean; reasoning: boolean; label: string; busy: boolean; accept: (reason?: string) => void; anyway: () => void }
function AcceptButton({ accepting, primary }: { accepting: Accepting; primary?: boolean }) {
  const t = useT();
  const { held, reasoning, label, busy, accept, anyway } = accepting;
  if (!held) return <Button size="sm" {...(primary ? { variant: 'primary' as const } : {})} isDisabled={busy} label={label} onClick={() => accept()} />;
  return reasoning ? null : <Button size="sm" variant="secondary" isDisabled={busy} label={`${t.task.gateAnyway}…`} onClick={anyway} />;
}

function HeldNotes({ task, accepting, onDone }: { task: Task; accepting: Accepting; onDone: () => void }) {
  const t = useT();
  if (!accepting.held) return null;
  return (
    <>
      <GateLine gate={task.gate} />
      {accepting.reasoning && <ReasonForm busy={accepting.busy} words={{ label: t.task.gateReason, hint: t.task.gateReasonHint, button: t.task.gateAnyway }} onAccept={(reason) => { onDone(); accepting.accept(reason); }} />}
    </>
  );
}

function RepeatedNote({ task }: { task: Task }) {
  const t = useT();
  return (
    <>
      <Text>{t.mine.repeatedLine(task.hold_repeats, gist(task))}</Text>
      <Text type="supporting" color="secondary">{t.mine.repeatedHint}</Text>
    </>
  );
}

function NeedCard({ task, isFirst, isOpen, onOpen, notify }: CardProps) {
  const t = useT();
  const kind = task.waiting?.kind ?? 'accept';
  const actions = { ...WAIT_ACTIONS[kind], accept: task.decides === true };
  const words = t.mine.kinds[kind];
  const merge = useMergeState(task);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [reasoning, setReasoning] = useState(false);
  const card = useRef<HTMLDetailsElement>(null);
  const act = (call: Promise<unknown>) => { setBusy(true); call.then(() => setText('')).catch((e: Error) => notify(e.message)).finally(() => setBusy(false)); };
  const conflicts = (merge?.conflicts.length ?? 0) > 0;
  const again = () => act(api(`/tasks/${task.id}`, 'PATCH', { status: 'ready' }));
  const label = useAcceptLabel(task, sendingAccept(busy, task), merge);
  const accepting: Accepting = {
    held: isHeld(task.gate), reasoning, label, busy: sendingAccept(busy, task),
    accept: (reason) => act(api(`/tasks/${task.id}/approve`, 'POST', { undoable: true, ...(reason ? reasonOf(task.gate, reason) : {}) })),
    anyway: () => { if (card.current) card.current.open = true; setReasoning(true); },
  };
  const replyLabel = (actions.accept && task.return_label) || words.reply;
  const againButton = actions.again && <Button size="sm" isDisabled={busy} label={kind === 'start' ? t.mine.startNow : t.dispatch.runAgain} onClick={again} />;

  return (
    <details ref={card} className={`ask-card ${kind}${isOpen ? ' open' : ''}`} open={isFirst} {...taskMark(task.id)}>
      <summary className="ask-card-head">
        <Badge variant={actions.tone} label={words.title} />
        <span className="ask-card-title"><Text weight="semibold" maxLines={1}>{task.title}</Text></span>
        {task.author_name && <Text type="supporting" color="secondary">{t.mine.postedBy(task.author_name)}</Text>}
        <span className="ask-card-quick" onClick={(e) => e.preventDefault()}>
          {actions.accept && merge && !conflicts && <AcceptButton accepting={accepting} />}
          {againButton}
          <button type="button" className="icon-btn tip" aria-label={t.mine.details} onClick={() => onOpen(task.id)}><NavIcon name="openAside" /></button>
        </span>
        <span className="ask-card-gist"><Text type="supporting" color="secondary" maxLines={1}>{gist(task)}</Text></span>
      </summary>
      <div className="ask-card-body">
        {kind === 'repeated' && <RepeatedNote task={task} />}
        <Account task={task} notify={notify} />
        {actions.accept && <AcceptNotes task={task} merge={merge} />}
        {actions.accept && <HeldNotes task={task} accepting={accepting} onDone={() => setReasoning(false)} />}
        <TextArea label={words.reply} isLabelHidden placeholder={words.placeholder} value={text} onChange={setText} rows={2} />
        <footer className="ask-card-foot">
          {actions.accept && <AcceptButton accepting={accepting} primary />}
          <Button variant={actions.accept ? 'secondary' : 'primary'} size="sm" isDisabled={busy || !text.trim()} label={replyLabel} onClick={() => act(tellTask(task, text.trim()))} />
          {againButton}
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
