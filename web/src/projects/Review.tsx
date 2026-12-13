import { useEffect, useState, type KeyboardEvent } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { FileLink, fileRef } from '../platform/FileRef';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { ChangeList, ChangeView, useChanges, type Step } from './CodeChanges';
import { CHANGE_MODES, findingsOn, type ChangeMode, type Finding, type ChangedFile, type Changes, type Source } from './codeApi';
import { useDrafts, useSeen, type Drafts } from './reviewState';
import { api, tellTask, type Task } from '../platform/api';

export const modeOf = (value: string): ChangeMode => CHANGE_MODES.find((one) => one === value) ?? 'branch';
const STEP_KEYS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
const typing = (target: EventTarget) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

export function stepOver(files: ChangedFile[], picked: string, onPick: (path: string) => void): Step {
  const at = Math.max(0, files.findIndex((file) => file.path === picked));
  return { at, count: files.length, onStep: (by) => { const next = files[(at + by + files.length) % files.length]; if (next) onPick(next.path); } };
}

export const stepKeys = (step: Step) => (e: KeyboardEvent) => {
  const by = STEP_KEYS[e.key];
  if (!by || typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  step.onStep(by);
};

type Owner = Pick<Task, 'id' | 'status' | 'updated'>;
interface Report { review: { findings: Finding[] } | null }
function useFindings(owner: Owner | undefined): Finding[] {
  const [got, setGot] = useState<{ key: string; findings: Finding[] }>({ key: '', findings: [] });
  const key = owner ? `${owner.id}:${owner.updated}` : '';
  useEffect(() => {
    if (!owner) return;
    let alive = true;
    api<Report>(`/tasks/${owner.id}/report`).then((report) => { if (alive) setGot({ key, findings: report.review?.findings ?? [] }); }, () => undefined);
    return () => { alive = false; };
  }, [owner, key]);
  return got.key === key ? got.findings : [];
}

interface Reviewing { source: Source; mode: ChangeMode; owner?: Owner | undefined; files: ChangedFile[]; picked: string; onPick: (path: string) => void }
export function useReviewing({ source, mode, owner, files, picked, onPick }: Reviewing) {
  const seen = useSeen(`${source.projectId}:${source.copy}:${mode}`);
  const drafts = useDrafts(`${source.projectId}:${source.copy}`);
  const current = files.find((file) => file.path === picked);
  const findings = useFindings(owner);
  return {
    current,
    findings,
    noted: (path: string) => findingsOn(findings, path).length,
    shownFindings: current ? findingsOn(findings, current.path) : [],
    isSeen: seen.isSeen,
    step: current ? stepOver(files, picked, onPick) : undefined,
    seen: current ? { on: seen.isSeen(current), onToggle: () => seen.toggle(current) } : undefined,
    drafts,
    send: owner ? (text: string) => tellTask(owner, text) : undefined,
  };
}

export const keysOf = (step: Step | undefined) => (step ? stepKeys(step) : undefined);

export function ChangeTotals({ changes }: { changes: Changes | null }) {
  const t = useT();
  if (!changes?.files.length) return null;
  const { plus, minus } = totalsOf(changes);
  return <Text type="supporting" color="secondary">{t.code.totals(changes.files.length, plus, minus)}</Text>;
}

const totalsOf = (changes: Changes) => ({ plus: changes.files.reduce((sum, file) => sum + file.additions, 0), minus: changes.files.reduce((sum, file) => sum + file.deletions, 0) });

export function ChangesButton({ source, stamp, onOpen }: { source: Source; stamp: string; onOpen: () => void }) {
  const t = useT();
  const { changes } = useChanges(source, 'branch', stamp);
  if (!changes?.files.length) return null;
  const { plus, minus } = totalsOf(changes);
  return <Button size="sm" variant="secondary" label={`${t.code.totals(changes.files.length, plus, minus)} · ${t.code.review}`} onClick={onOpen} />;
}

interface BarProps { drafts: Drafts; onSend: (text: string) => Promise<unknown>; notify: (m: string) => void }
export function DraftsBar({ drafts, onSend, notify }: BarProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!drafts.drafts.length) return null;
  const send = () => {
    setBusy(true);
    const said = t.code.commentsSaid(drafts.drafts.map((draft) => t.code.commentLine(fileRef(draft.path, draft.from, draft.to), draft.before, draft.text)));
    onSend(said).then(() => { drafts.clear(); notify(t.code.commentsSent); }, (e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return (
    <div className="code-review-drafts">
      {open && (
        <ul className="code-review-draft-list">
          {drafts.drafts.map((draft) => (
            <li key={draft.id}>
              <FileLink target={fileRef(draft.path, draft.from, draft.to)}><code>{fileRef(draft.path, draft.from, draft.to)}</code></FileLink>
              <Text>{draft.text}</Text>
              <button type="button" className="icon-btn" aria-label={t.code.removeComment} title={t.code.removeComment} onClick={() => drafts.remove(draft.id)}><NavIcon name="close" /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="code-review-drafts-bar">
        <button type="button" className="code-review-drafts-toggle" aria-expanded={open} onClick={() => setOpen(!open)}><NavIcon name={open ? 'down' : 'up'} />{t.code.comments(drafts.drafts.length)}</button>
        <Button size="sm" variant="primary" label={t.code.sendComments} isDisabled={busy} onClick={send} />
      </div>
    </div>
  );
}

interface ReviewProps { source: Source; base: string; stamp: string; owner?: Owner | undefined; notify: (m: string) => void }
export function Review({ source, base, stamp, owner, notify }: ReviewProps) {
  const t = useT();
  const [mode, setMode] = useState<ChangeMode>('branch');
  const [fresh, setFresh] = useState(0);
  const [picked, setPicked] = useState('');
  const [listed, setListed] = useState(false);
  const { changes, problem } = useChanges(source, mode, `${stamp}:${fresh}`);
  const files = changes?.files ?? [];
  const shown = files.some((file) => file.path === picked) ? picked : files[0]?.path ?? '';
  const review = useReviewing({ source, mode, owner, files, picked: shown, onPick: setPicked });
  return (
    <div className="code-review-box">
    <div className={`code-review${listed ? ' listed' : ''}`} tabIndex={-1} onKeyDown={keysOf(review.step)}>
      <div className="code-review-top">
        <button type="button" className="code-review-list-toggle" aria-expanded={listed} onClick={() => setListed(!listed)}><NavIcon name="list" />{t.code.files}</button>
        <ChangeTotals changes={changes} />
        {review.findings.length > 0 && <span className="code-review-found"><NavIcon name="stepReview" />{t.code.findings(review.findings.length)}</span>}
        <span className="code-review-top-actions">
          <SegmentedControl size="sm" label={t.code.compare} value={mode} onChange={(next) => setMode(modeOf(next))}>
            <SegmentedControlItem value="branch" label={t.code.modeBranchShort(changes?.base ?? base)} />
            <SegmentedControlItem value="step" label={t.code.modeStep} />
            <SegmentedControlItem value="working" label={t.code.modeWorkingShort} />
          </SegmentedControl>
          <button type="button" className="icon-btn tip" aria-label={t.code.refresh} onClick={() => setFresh((n) => n + 1)}><NavIcon name="history" /></button>
        </span>
      </div>
      <aside className="code-review-files">
        <div className="code-tree" role="list" aria-label={t.code.changes}>
          {problem ? <div className="code-note"><Text type="supporting" color="secondary">{problem}</Text></div> : <ChangeList changes={changes} picked={shown} onPick={(path) => { setPicked(path); setListed(false); }} isSeen={review.isSeen} noted={review.noted} />}
        </div>
      </aside>
      <section className="code-review-file">
        {review.current && <ChangeView key={`${mode}:${shown}`} source={source} mode={mode} path={shown} stamp={`${stamp}:${fresh}`} step={review.step} seen={review.seen} findings={review.shownFindings} drafts={review.send ? review.drafts : undefined} />}
        {review.current && review.send && !review.drafts.drafts.length && <div className="code-review-hint"><Text type="supporting" color="secondary">{t.code.selectToComment}</Text></div>}
      </section>
      {review.send && <DraftsBar drafts={review.drafts} onSend={review.send} notify={notify} />}
    </div>
    </div>
  );
}
