import { useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import type { Task } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { useChangeTotals } from '../projects/Review';
import { PullLink } from './Acceptance';
import { decisionOutcome, mergesNext, middleCut, outlookInDetails } from './decision';
import { outlookLine, type MergeState } from './MergeNote';
import { EvidenceLine } from './EvidenceLine';
import { GateLine } from './GateLine';

const RETURN_ROWS = 2;

function BranchFrom({ branch, notify }: { branch: string; notify: (m: string) => void }) {
  const t = useT();
  const copy = () => void navigator.clipboard.writeText(branch).then(() => notify(t.task.branchCopied));
  return (
    <span className="decision-branch" title={branch}>
      {t.task.decisionFrom}&nbsp;<code>{middleCut(branch)}</code>
      <button type="button" className="icon-btn tip" aria-label={t.task.branchCopy} onClick={copy}><NavIcon name="copy" /></button>
    </span>
  );
}

function Details({ task, merge }: { task: Task; merge: MergeState | null }) {
  const t = useT();
  const lines = [
    merge && mergesNext(task) ? `${t.steps.choices.merge_method?.[merge.method] ?? merge.method} · ${t.task.decisionCommits(merge.ahead)}` : '',
    merge?.uncommitted ? t.task.decisionUncommitted : '',
    merge && mergesNext(task) && outlookInDetails(merge) ? outlookLine(t, merge) : '',
  ].filter(Boolean);
  if (!lines.length && !task.pull) return null;
  return (
    <details className="decision-details">
      <summary><Text type="supporting" color="secondary">{t.task.decisionDetails}</Text></summary>
      <div className="decision-details-body">
        {task.pull && <PullLink pull={task.pull} />}
        {lines.map((line) => <Text key={line} type="supporting" color="secondary">{line}</Text>)}
      </div>
    </details>
  );
}

interface Props { task: Task; merge: MergeState | null; label: string; busy: boolean; isBlocked: boolean; onAccept: (override?: string) => void; onReview: () => void; onReturn: (text: string) => void; notify: (m: string) => void; children?: ReactNode }

function AnywayForm({ busy, onAccept }: { busy: boolean; onAccept: (override: string) => void }) {
  const t = useT();
  const [reason, setReason] = useState('');
  return (
    <div className="decision-form decision-return">
      <TextArea label={t.task.gateReason} rows={RETURN_ROWS} value={reason} onChange={setReason} description={t.task.gateReasonHint} />
      <div className="row end"><Button size="sm" variant="primary" label={t.task.gateAnyway} isDisabled={busy || !reason.trim()} onClick={() => onAccept(reason.trim())} /></div>
    </div>
  );
}

function DecisionText({ task, merge, label, held, hasTotals, notify }: { task: Task; merge: MergeState | null; label: string; held: boolean; hasTotals: { files: number; plus: number; minus: number } | null; notify: (m: string) => void }) {
  const t = useT();
  const clash = !!merge?.conflicts.length;
  return (
    <div className="review-bar-text">
      <Text weight="medium">{`${t.task.decisionYours} · ${decisionOutcome(t.task, task, merge, label)}`}</Text>
      <span className="decision-facts">
        {hasTotals && <Text type="supporting" color="secondary" hasTabularNumbers>{t.code.totals(hasTotals.files, hasTotals.plus, hasTotals.minus)}</Text>}
        {hasTotals && task.branch && <Text type="supporting" color="secondary"><BranchFrom branch={task.branch} notify={notify} /></Text>}
        {clash && merge && <span className="decision-clash">{outlookLine(t, merge)}</span>}
        <Details task={task} merge={merge} />
      </span>
      <EvidenceLine evidence={task.evidence ?? []} behind={merge?.behind ?? 0} />
      <GateLine gate={task.gate} />
      {held && <Text type="supporting" color="secondary">{t.task.gateHeld}</Text>}
    </div>
  );
}

export function DecisionBar({ task, merge, label, busy, isBlocked, onAccept, onReview, onReturn, notify, children }: Props) {
  const t = useT();
  const totals = useChangeTotals({ projectId: task.project_id, copy: task.id }, `${task.updated}`);
  const [returning, setReturning] = useState(false);
  const [anyway, setAnyway] = useState(false);
  const held = task.gate?.state === 'unsatisfied' && task.gate.blocks;
  const [text, setText] = useState('');
  const back = task.return_label ?? '';
  const send = () => { onReturn(text.trim()); setText(''); setReturning(false); };
  return (
    <div className="review-bar-box">
      <div className={`review-bar decision-bar${merge?.conflicts.length ? ' clash' : ''}`}>
        <DecisionText task={task} merge={merge} label={label} held={held} hasTotals={totals} notify={notify} />
        <div className="decision-actions">
          {totals && <Button size="sm" variant="ghost" label={t.task.decisionChanges} onClick={onReview} />}
          {back && <Button size="sm" variant="secondary" label={`${back}…`} isDisabled={busy} onClick={() => setReturning((was) => !was)} />}
          {held && <Button size="sm" variant="secondary" label={`${t.task.gateAnyway}…`} isDisabled={busy} onClick={() => setAnyway((was) => !was)} />}
          <Button variant="primary" size="sm" label={label} isDisabled={busy || isBlocked || held} onClick={() => onAccept()} />
        </div>
      </div>
      {returning && (
        <div className="decision-form decision-return">
          <TextArea label={back} isLabelHidden rows={RETURN_ROWS} value={text} onChange={setText} placeholder={t.task.placeholderReview} />
          <div className="row end"><Button size="sm" variant="primary" label={back} isDisabled={busy || !text.trim()} onClick={send} /></div>
        </div>
      )}
      {anyway && held && <AnywayForm busy={busy} onAccept={(reason) => { setAnyway(false); onAccept(reason); }} />}
      {children}
    </div>
  );
}
