import { useEffect, useState, type ReactNode } from 'react';
import { TaskDiagrams } from './TaskDiagrams';
import { Markdown } from '@astryxdesign/core/Markdown';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { Text } from '@astryxdesign/core/Text';
import { api, type Environment, type TaskProcess } from '../platform/api';
import { useT } from '../platform/i18n';
import { TitledPart } from '../platform/TitledPart';

type Confirmed = 'passed' | 'failed' | 'not_run';
interface Ran { step: string; ts: number; command: string; passed: boolean; output: string; current: boolean }
interface Finding { file: string; line: number | null; severity: string; text: string }
interface Report {
  changed: { path: string; added: number | null; removed: number | null }[] | null;
  checked: Ran[];
  review: { step: string; ts: number; verdict: string; passed: boolean; summary: string; findings: Finding[] } | null;
  claims: { step: string; ts: number; summary: string; unfinished: string; alsoChanged?: string; unverified?: string; checks: { command: string; passed: boolean; confirmed: Confirmed }[]; criteria: { text: string; met: boolean; evidence: string }[] } | null;
  environments: Environment[]; processes: TaskProcess[]; shots: number;
}

const SEVERITY_COLOR: Record<string, string> = { blocker: 'red', major: 'orange', minor: 'gray' };
const DEFAULT_SEVERITY_COLOR = 'orange';
const CONFIRMED_COLOR: Record<Confirmed, string> = { passed: 'green', failed: 'red', not_run: 'gray' };
const passColor = (passed: boolean) => (passed ? 'green' : 'red');

interface TaskReportProps { taskId: string; projectId: string; stamp: string; onDiff: () => void; onShots: () => void; notify: (m: string) => void }

export function TaskReport({ taskId, projectId, stamp, onDiff, onShots, notify }: TaskReportProps) {
  const t = useT();
  const [report, setReport] = useState<Report | null>(null);
  useEffect(() => {
    let live = true;
    api<Report>(`/tasks/${taskId}/report`).then((got) => { if (live) setReport(got); }).catch((e: Error) => notify(e.message));
    return () => { live = false; };
  }, [taskId, stamp, notify]);
  if (!report) return <div className="task-report"><Text color="secondary">{t.common.loading}</Text></div>;
  const { changed, checked, review, claims, environments, processes, shots } = report;
  const time = (ts: number) => new Date(ts).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const lines = (pick: 'added' | 'removed') => (changed ?? []).reduce((sum, f) => sum + (f[pick] ?? 0), 0);
  return (
    <div className="task-report">
      <TaskDiagrams taskId={taskId} projectId={projectId} stamp={stamp} editable={false} notify={notify} />
      <Part title={t.report.checked} hint={t.report.checkedHint}>
        {!checked.length && <Text color="secondary">{t.report.notChecked}</Text>}
        {checked.map((c) => (
          <details key={`${c.step}:${c.command}`} className="report-ran">
            <summary>
              <span className={`chip chip-${passColor(c.passed)}`}>{c.passed ? t.report.passed : t.report.failed}</span>
              <code>{c.command}</code>
              {!c.current && <span className="chip chip-orange" title={t.report.staleHint}>{t.report.stale}</span>}
              <Text type="supporting" color="secondary">{c.step} · {time(c.ts)}</Text>
            </summary>
            <pre>{c.output || t.report.noOutput}</pre>
          </details>
        ))}
      </Part>
      <Part title={t.report.changed} hint={changed?.length ? t.report.changedTotal(changed.length, lines('added'), lines('removed')) : ''}>
        {changed === null && <Text color="secondary">{t.report.noWorktree}</Text>}
        {changed?.length === 0 && <Text color="secondary">{t.task.noChanges}</Text>}
        {!!changed?.length && (
    <>
            <ul className="report-files">
              {changed.map((f) => <li key={f.path}><code>{f.path}</code><span className="report-added">{f.added === null ? '' : `+${f.added}`}</span><span className="report-removed">{f.removed === null ? t.report.binary : `−${f.removed}`}</span></li>)}
            </ul>
            <button type="button" className="link" onClick={onDiff}>{t.report.openDiff}</button>
          </>
        )}
      </Part>
      <Part title={t.report.review} hint={review ? `${review.step} · ${time(review.ts)}` : ''}>
        {!review && <Text color="secondary">{t.report.noReview}</Text>}
        {review && (
    <>
            <div className="report-verdict"><span className={`chip chip-${passColor(review.passed)}`}>{review.passed ? t.report.reviewPassed : t.report.reviewChanges}</span><Text type="supporting" color="secondary">{t.report.findings(review.findings.length)}</Text></div>
            {review.findings.map((f, i) => (
              <div key={i} className="report-finding">
                <span className={`chip chip-${SEVERITY_COLOR[f.severity] ?? DEFAULT_SEVERITY_COLOR}`}>{t.report.severity[f.severity] ?? f.severity}</span>
                <code>{f.file}{f.line ? `:${f.line}` : ''}</code>
                <span className="report-text">{f.text}</span>
              </div>
            ))}
            {review.summary && <Markdown density="compact" components={MARKDOWN_PARTS}>{review.summary}</Markdown>}
          </>
        )}
      </Part>
      <Part title={t.report.runs} hint="">
        {!environments.length && !processes.length && <Text color="secondary">{t.report.runsNowhere}</Text>}
        {environments.map((e) => (
          <div key={e.id} className="report-run">
            <span className={`run-dot run-${e.state}`} aria-hidden="true" />
            <b>{e.name}</b><span className={`run-state run-${e.state}`}>{t.env.states[e.state]}</span>
            {e.url && <a href={e.url} target="_blank" rel="noreferrer">{e.url}</a>}
            {e.revisions[projectId] && <code>{e.revisions[projectId]}</code>}
          </div>
        ))}
        {processes.map((p) => (
          <div key={p.id} className="report-run">
            <span className="run-dot run-updating" aria-hidden="true" />
            <b>{p.name}</b>{p.url && <a href={p.url} target="_blank" rel="noreferrer">{p.url}</a>}<code>{p.command}</code>
          </div>
        ))}
        {shots > 0 && <button type="button" className="link" onClick={onShots}>{t.task.tabShots(shots)}</button>}
      </Part>
      <Part title={t.report.claims} hint={t.report.claimsHint} claimed>
        <Claims claims={claims} time={time} />
      </Part>
    </div>
  );
}

function Claims({ claims, time }: { claims: Report['claims']; time: (ts: number) => string }) {
  const t = useT();
  if (!claims) return <Text color="secondary">{t.report.noClaims}</Text>;
  return (
    <>
      <Text type="supporting" color="secondary">{claims.step} · {time(claims.ts)}</Text>
      <Markdown density="compact" components={MARKDOWN_PARTS}>{claims.summary}</Markdown>
      {claims.checks.map((c) => (
        <div key={c.command} className="report-finding">
          <span className={`chip chip-${CONFIRMED_COLOR[c.confirmed]}`}>{t.report.confirmed[c.confirmed]}</span>
          <code>{c.command}</code>
          <span>{c.passed ? t.report.saidPassed : t.report.saidFailed}</span>
        </div>
      ))}
      {claims.criteria.map((c) => (
        <div key={c.text} className="report-finding">
          <span className="chip chip-gray">{c.met ? t.report.saidMet : t.report.saidUnmet}</span>
          <span className="report-text">{c.text}</span>
          {c.evidence && <small className="report-evidence">{c.evidence}</small>}
        </div>
      ))}
      {claims.unfinished && <div><Text type="supporting" color="secondary">{t.task.accountUnfinished}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{claims.unfinished}</Markdown></div>}
      {claims.alsoChanged && <div><Text type="supporting" color="secondary">{t.task.accountAlsoChanged}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{claims.alsoChanged}</Markdown></div>}
      {claims.unverified && <div><Text type="supporting" color="secondary">{t.task.accountUnverified}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{claims.unverified}</Markdown></div>}
    </>
  );
}

function Part({ title, hint, claimed, children }: { title: string; hint: string; claimed?: boolean; children: ReactNode }) {
  return <TitledPart className={`report-part${claimed ? ' claimed' : ''}`} title={title} hint={hint}>{children}</TitledPart>;
}
