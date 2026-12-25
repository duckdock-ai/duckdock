import { useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ButtonGroup } from '@astryxdesign/core/ButtonGroup';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import type { Task } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT, type Dict } from '../platform/i18n';
import { useChangeTotals } from '../projects/Review';
import { PullRow } from '../platform/PullRow';
import { branchShown, copySourceOf, decisionOutcome, isHeld, mergesNext, middleCut, openWaitOf, outlookInDetails } from './decision';
import { outlookLine, type MergeState } from './MergeNote';
import { EvidenceLine, explainOf } from './EvidenceLine';
import { GateLine } from './GateLine';
import { rawCheck } from './gateWords';
import { gateWordsOf } from './gateWordsOf';
import { DecisionBreaks } from './DecisionBreaks';

const RETURN_ROWS = 2;

function BranchFrom({ branch, taskId, notify }: { branch: string; taskId: string; notify: (m: string) => void }) {
  const t = useT();
  const copy = () => void navigator.clipboard.writeText(branch).then(() => notify(t.task.branchCopied));
  return (
    <button type="button" className="decision-branch" title={`${branch} · ${t.task.branchCopy}`} aria-label={`${t.task.branchCopy}: ${branch}`} onClick={copy}>
      <NavIcon name="branch" /><code>{middleCut(branchShown(branch, taskId))}</code>
    </button>
  );
}

function Details({ task, merge }: { task: Task; merge: MergeState | null }) {
  const t = useT();
  const lines = [
    ...(task.evidence ?? []).map((one) => explainOf(t.task, one) ?? ''),
    merge && mergesNext(task) ? `${t.steps.choices.merge_method?.[merge.method] ?? merge.method} · ${t.task.decisionCommits(merge.ahead)}` : '',
    merge?.uncommitted && mergesNext(task) ? t.task.decisionUncommitted : '',
    merge && mergesNext(task) && outlookInDetails(merge) ? outlookLine(t, merge) : '',
    ...(task.gate?.checks ?? []).map((check) => t.task.gateRaw(rawCheck(gateWordsOf(t), check), check.value)),
    ...(task.gate?.holds ?? []).map((hold) => t.task.gateHeldBy(hold.by, hold.why)),
  ].filter(Boolean);
  const pulls = task.pulls ?? [];
  if (!lines.length && !pulls.length) return null;
  return (
    <details className="decision-details">
      <summary><Text type="supporting" color="secondary">{t.task.decisionDetails}</Text></summary>
      <div className="decision-details-body">
        {pulls.map((pull) => <PullRow key={pull.id} pull={pull} />)}
        {lines.map((line) => <Text key={line} type="supporting" color="secondary">{line}</Text>)}
      </div>
    </details>
  );
}

interface Props { task: Task; merge: MergeState | null; label: string; busy: boolean; isBlocked: boolean; onAccept: (reason?: string) => void; onReview: () => void; onReturn: (text: string) => void; notify: (m: string) => void; children?: ReactNode }

export interface ReasonWords { label: string; hint: string; button: string }
export function ReasonForm({ busy, words, onAccept }: { busy: boolean; words: ReasonWords; onAccept: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  return (
    <div className="decision-form decision-return">
      <TextArea label={words.label} rows={RETURN_ROWS} value={reason} onChange={setReason} description={words.hint} />
      <div className="row end"><Button size="sm" variant="primary" label={words.button} isDisabled={busy || !reason.trim()} onClick={() => onAccept(reason.trim())} /></div>
    </div>
  );
}

function leadOf(t: Dict, task: Task, merge: MergeState | null, label: string): string {
  const open = openWaitOf(task);
  if (open) return t.mine.kinds[open].title;
  const into = mergesNext(task) && merge?.into && (merge.files || merge.conflicts.length) ? merge.into : '';
  return into ? t.task.readyToApply(into) : `${t.task.decisionYours} · ${decisionOutcome(t.task, task, merge, label)}`;
}

interface TextProps { task: Task; merge: MergeState | null; label: string; held: boolean; hasTotals: { files: number; plus: number; minus: number } | null; onReview: () => void; notify: (m: string) => void }
function DecisionText({ task, merge, label, held, hasTotals, onReview, notify }: TextProps) {
  const t = useT();
  const clash = !!merge?.conflicts.length;
  const open = openWaitOf(task);
  return (
    <div className="review-bar-text">
      <span className="decision-sentence">
        <Text weight="medium">{leadOf(t, task, merge, label)}</Text>
        {hasTotals && <Text color="secondary" hasTabularNumbers>{t.code.totals(hasTotals.files, hasTotals.plus, hasTotals.minus)}</Text>}
        {hasTotals && <button type="button" className="link" onClick={onReview}>{t.task.seeChanges}</button>}
        {hasTotals && task.branch && <BranchFrom branch={task.branch} taskId={task.id} notify={notify} />}
      </span>
      {open && task.waiting?.why && <span className="decision-open"><Text type="supporting" maxLines={3}>{task.waiting.why}</Text></span>}
      {clash && merge && <span className="decision-clash">{outlookLine(t, merge)}</span>}
      <span className="decision-checks">
        <EvidenceLine task={task} behind={merge?.behind ?? 0} />
        <Details task={task} merge={merge} />
      </span>
      <GateLine gate={task.gate} />
      {held && <Text type="supporting" color="secondary">{t.task.gateHeld}</Text>}
    </div>
  );
}

export function DecisionBar({ task, merge, label, busy, isBlocked, onAccept, onReview, onReturn, notify, children }: Props) {
  const t = useT();
  const totals = useChangeTotals(copySourceOf(task), `${task.updated}`);
  const [returning, setReturning] = useState(false);
  const [reasoning, setReasoning] = useState(false);
  const held = isHeld(task.gate);
  const words = held ? { label: t.task.gateReason, hint: t.task.gateReasonHint, button: t.task.gateAnyway } : { label: t.task.decideWhyLabel, hint: t.task.decideWhyHint, button: label };
  const [text, setText] = useState('');
  const back = task.return_label || t.moves.sendBack;
  const send = () => { onReturn(text.trim()); setText(''); setReturning(false); };
  const noted = held ? t.task.gateAnyway : t.task.acceptWithNote(label);
  const settle = openWaitOf(task) ? 'secondary' : 'primary';
  return (
    <div className="review-bar-box">
      <div className={`review-bar decision-bar${merge?.conflicts.length ? ' clash' : ''}`}>
        <DecisionText task={task} merge={merge} label={label} held={held} hasTotals={totals} onReview={onReview} notify={notify} />
        <div className="decision-actions">
          <Button size="sm" variant={settle === 'primary' ? 'secondary' : 'primary'} label={`${back}…`} isDisabled={busy} onClick={() => setReturning((was) => !was)} />
          {held
            ? <Button variant={settle} size="sm" label={`${noted}…`} isDisabled={busy} onClick={() => setReasoning((was) => !was)} />
            : (
              <ButtonGroup label={label} size="sm">
                <Button variant={settle} size="sm" label={label} isDisabled={busy || isBlocked} onClick={() => onAccept()} />
                <DropdownMenu items={[{ label: noted, description: t.task.decideWhyHint, onClick: () => setReasoning(true) }]} alignment="end" renderTrigger={(props) => <IconButton {...props} size="sm" variant={settle} label={noted} icon={<Icon icon="chevronDown" />} isDisabled={busy || isBlocked} />} />
              </ButtonGroup>
            )}
        </div>
      </div>
      <DecisionBreaks task={task} busy={busy} onSendBack={(remark) => { setText(remark); setReasoning(false); setReturning(true); }} onReason={() => { setReturning(false); setReasoning(true); }} />
      {returning && (
        <div className="decision-form decision-return">
          <TextArea label={back} isLabelHidden rows={RETURN_ROWS} value={text} onChange={setText} placeholder={t.task.placeholderReview} />
          <div className="row end"><Button size="sm" variant="primary" label={back} isDisabled={busy || !text.trim()} onClick={send} /></div>
        </div>
      )}
      {reasoning && <ReasonForm busy={busy} words={words} onAccept={(reason) => { setReasoning(false); onAccept(reason); }} />}
      {children}
    </div>
  );
}
