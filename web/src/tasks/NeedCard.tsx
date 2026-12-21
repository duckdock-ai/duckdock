import { useRef, useState } from 'react';
import { NavIcon } from '../platform/icons';
import { taskMark } from './shownTasks';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api, reportOf, tellTask, type Task, type WaitKind } from '../platform/api';
import { useMergeState } from './MergeNote';
import { AcceptNotes, useAcceptLabel } from './Acceptance';
import { ReasonForm } from './DecisionBar';
import { GateLine } from './GateLine';
import { isHeld, openWaitOf, reasonOf } from './decision';
import { Account } from './Account';
import { HostNeed } from './HostNeed';
import { useT } from '../platform/i18n';
import { sendingAccept } from '../platform/held';
import { SnoozeMenu } from '../platform/snoozes';

const WAIT_ACTIONS: Record<WaitKind, { again: boolean; tone: 'purple' | 'orange' | 'red' | 'blue' }> = {
  repeated: { again: true, tone: 'red' },
  question: { again: false, tone: 'blue' },
  stopped: { again: true, tone: 'red' },
  held: { again: false, tone: 'orange' },
  unfinished: { again: false, tone: 'orange' },
  unreported: { again: false, tone: 'orange' },
  accept: { again: false, tone: 'purple' },
  start: { again: true, tone: 'blue' },
};
interface CardProps { task: Task; startsOpen?: boolean; isOpen: boolean; apart?: string | undefined; onOpen?: (id: string) => void; notify: (m: string) => void }

const gist = (task: Task): string => { const { held, work } = reportOf(task); return (held?.text ?? (task.waiting?.why || work?.summary) ?? '').replace(/\s+/g, ' ').trim(); };

interface Accepting { held: boolean; reasoning: boolean; label: string; busy: boolean; accept: (reason?: string) => void; anyway: () => void }
function AcceptButton({ accepting, primary, quiet }: { accepting: Accepting; primary?: boolean; quiet?: boolean }) {
  const t = useT();
  const { held, reasoning, label, busy, accept, anyway } = accepting;
  if (!held) return <Button size="sm" {...(primary ? { variant: 'primary' as const } : quiet ? { variant: 'ghost' as const } : {})} isDisabled={busy} label={label} onClick={() => accept()} />;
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

const CardTitle = ({ task, shown }: { task: Task; shown: boolean }) => (shown ? <Text weight="semibold" maxLines={1}>{task.title}</Text> : null);
function Opener({ task, onOpen }: Pick<CardProps, 'task' | 'onOpen'>) {
  const t = useT();
  return onOpen ? <button type="button" className="icon-btn tip" aria-label={t.mine.details} onClick={() => onOpen(task.id)}><NavIcon name="openAside" /></button> : null;
}

function ReplyButton({ text, primary, busy, label, onSend }: { text: string; primary: boolean; busy: boolean; label: string; onSend: () => void }) {
  if (!text.trim()) return null;
  return <Button variant={primary ? 'primary' : 'secondary'} size="sm" isDisabled={busy} label={label} onClick={onSend} />;
}

const ApartLine = ({ text }: { text: string | undefined }) => (text ? <span className="ask-card-apart"><Text type="supporting" weight="medium" color="primary" maxLines={1}>{text}</Text></span> : null);

export function NeedCard({ task, startsOpen = false, isOpen, apart, onOpen, notify }: CardProps) {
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
  const quickAccept = !!merge && !merge.conflicts.length;
  const again = () => act(api(`/tasks/${task.id}`, 'PATCH', { status: 'ready' }));
  const label = useAcceptLabel(task, sendingAccept(busy, task), merge);
  const accepting: Accepting = {
    held: isHeld(task.gate), reasoning, label, busy: sendingAccept(busy, task),
    accept: (reason) => act(api(`/tasks/${task.id}/approve`, 'POST', { undoable: true, ...(reason ? reasonOf(task.gate, reason) : {}) })),
    anyway: () => { if (card.current) card.current.open = true; setReasoning(true); },
  };
  const replyLabel = (actions.accept && task.return_label) || words.reply;
  const open = !!openWaitOf(task);
  const againButton = actions.again && <Button size="sm" isDisabled={busy} label={kind === 'start' ? t.mine.startNow : kind === 'stopped' ? t.task.continueWork : t.dispatch.runAgain} onClick={again} />;

  return (
    <details ref={card} className={`ask-card ${kind}${isOpen ? ' open' : ''}`} open={startsOpen} {...taskMark(task.id)}>
      <summary className="ask-card-head">
        <Badge variant={actions.tone} label={words.title} />
        <span className="ask-card-title"><CardTitle task={task} shown={!!onOpen} /></span>
        {task.author_name && <Text type="supporting" color="secondary">{t.mine.postedBy(task.author_name)}</Text>}
        <span className="ask-card-quick" onClick={(e) => e.preventDefault()}>
          {open && <Button size="sm" label={t.mine.details} onClick={() => { if (onOpen) onOpen(task.id); else if (card.current) card.current.open = true; }} />}
          {actions.accept && quickAccept && <AcceptButton accepting={accepting} quiet={open} />}
          {againButton}
          <SnoozeMenu target={{ kind: 'task', id: task.id, wait: kind }} notify={notify} />
          <Opener task={task} onOpen={onOpen} />
        </span>
        <ApartLine text={apart} />
        <span className="ask-card-gist"><Text type="supporting" color="secondary" maxLines={1}>{gist(task)}</Text></span>
      </summary>
      <div className="ask-card-body">
        {kind === 'repeated' && <RepeatedNote task={task} />}
        <Account task={task} notify={notify} />
        <HostNeed task={task} notify={notify} />
        {actions.accept && <AcceptNotes task={task} merge={merge} />}
        {actions.accept && <HeldNotes task={task} accepting={accepting} onDone={() => setReasoning(false)} />}
        <TextArea label={words.reply} isLabelHidden placeholder={words.placeholder} value={text} onChange={setText} rows={2} />
        <footer className="ask-card-foot">
          {actions.accept && <AcceptButton accepting={accepting} primary={!open} />}
          <ReplyButton text={text} primary={!actions.accept || open} busy={busy} label={replyLabel} onSend={() => act(tellTask(task, text.trim()))} />
          {againButton}
          <span className="spacer" />
          <SnoozeMenu target={{ kind: 'task', id: task.id, wait: kind }} notify={notify} />
        </footer>
      </div>
    </details>
  );
}
