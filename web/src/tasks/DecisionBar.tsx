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

interface Props { task: Task; merge: MergeState | null; label: string; busy: boolean; isBlocked: boolean; onAccept: () => void; onReview: () => void; onReturn: (text: string) => void; notify: (m: string) => void; children?: ReactNode }
export function DecisionBar({ task, merge, label, busy, isBlocked, onAccept, onReview, onReturn, notify, children }: Props) {
  const t = useT();
  const totals = useChangeTotals({ projectId: task.project_id, copy: task.id }, `${task.updated}`);
  const [returning, setReturning] = useState(false);
  const [text, setText] = useState('');
  const clash = !!merge?.conflicts.length;
  const back = task.return_label ?? '';
  const send = () => { onReturn(text.trim()); setText(''); setReturning(false); };
  return (
    <div className="review-bar-box">
      <div className={`review-bar decision-bar${clash ? ' clash' : ''}`}>
        <div className="review-bar-text">
          <Text weight="medium">{`${t.task.decisionYours} · ${decisionOutcome(t.task, task, merge, label)}`}</Text>
          <span className="decision-facts">
            {totals && <Text type="supporting" color="secondary" hasTabularNumbers>{t.code.totals(totals.files, totals.plus, totals.minus)}</Text>}
            {totals && task.branch && <Text type="supporting" color="secondary"><BranchFrom branch={task.branch} notify={notify} /></Text>}
            {clash && merge && <span className="decision-clash">{outlookLine(t, merge)}</span>}
            <Details task={task} merge={merge} />
          </span>
          <EvidenceLine evidence={task.evidence ?? []} behind={merge?.behind ?? 0} />
        </div>
        <div className="decision-actions">
          {totals && <Button size="sm" variant="ghost" label={t.task.decisionChanges} onClick={onReview} />}
          {back && <Button size="sm" variant="secondary" label={`${back}…`} isDisabled={busy} onClick={() => setReturning((was) => !was)} />}
          <Button variant="primary" size="sm" label={label} isDisabled={busy || isBlocked} onClick={onAccept} />
        </div>
      </div>
      {returning && (
        <div className="decision-form decision-return">
          <TextArea label={back} isLabelHidden rows={RETURN_ROWS} value={text} onChange={setText} placeholder={t.task.placeholderReview} />
          <div className="row end"><Button size="sm" variant="primary" label={back} isDisabled={busy || !text.trim()} onClick={send} /></div>
        </div>
      )}
      {children}
    </div>
  );
}
