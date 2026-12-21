import { useCallback, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { command, type EvalRun, type Improvement, type ImprovementEval, type ImprovementKind, type ImprovementReview, type State } from '../platform/api';
import { CheckDialog } from '../evals/CheckDialog';
import { verdictWords } from '../evals/verdictWords';
import { showEvalRun } from '../platform/route';
import { useT } from '../platform/i18n';
import { sharedLoad, useShared, useToldFailure } from '../platform/sharedLoad';

const KIND_TONE: Record<ImprovementKind, 'purple' | 'blue' | 'teal' | 'orange' | 'cyan' | 'pink' | 'yellow'> = { pipeline: 'purple', purpose: 'blue', prompt: 'teal', skill: 'cyan', tools: 'orange', missing: 'pink', rule: 'yellow' };
const EVAL_TONE: Record<ImprovementEval, 'neutral' | 'warning' | 'success' | 'error'> = { none: 'neutral', needed: 'warning', better: 'success', same: 'neutral', worse: 'error' };
const STATE_TONE = { open: 'neutral', accepted: 'success', rejected: 'neutral', failed: 'error' } as const;
const INPUT_SHOWN_CHARS = 2400;
const SHORT_ID_CHARS = 8;
const labelOf = (labels: Record<string, string>, key: string) => labels[key] ?? key;
const shownInput = (input: Record<string, unknown>) => { const text = JSON.stringify(input, null, 2); return text.length > INPUT_SHOWN_CHARS ? `${text.slice(0, INPUT_SHOWN_CHARS)}\n…` : text; };

interface CardProps { item: Improvement; state: State; check: EvalRun | undefined; onOpen: (id: string) => void; onDone: () => void; notify: (m: string) => void }

function Evidence({ item, state, onOpen }: Pick<CardProps, 'item' | 'state' | 'onOpen'>) {
  const t = useT();
  if (!item.evidence.length) return null;
  const titled = (id: string) => state.tasks.find((task) => task.id === id)?.title;
  return (
    <section className="improve-part" aria-label={t.improve.evidence}>
      <Text type="supporting" weight="semibold" color="secondary">{t.improve.evidence}</Text>
      <ul className="improve-evidence">
        {item.evidence.map((e, i) => (
          <li key={`${e.signal}-${i}`}>
            <span className="improve-signal"><Text weight="semibold">{labelOf(t.improve.signals, e.signal)}</Text>{e.count > 0 && <Text color="secondary" hasTabularNumbers>{t.improve.times(e.count)}</Text>}</span>
            {e.detail && <Text>{e.detail}</Text>}
            {e.tasks.length > 0 && (
              <span className="improve-tasks">
                {e.tasks.map((id) => { const title = titled(id); return title ? <button key={id} type="button" className="improve-task" onClick={() => onOpen(id)}>{title}</button> : <code key={id}>{id.slice(0, SHORT_ID_CHARS)}</code>; })}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Change({ item }: Pick<CardProps, 'item'>) {
  const t = useT();
  return (
    <section className="improve-part" aria-label={t.improve.change}>
      <Text type="supporting" weight="semibold" color="secondary">{t.improve.change}</Text>
      {!item.change.length && <Text color="secondary">{t.improve.noChange}</Text>}
      {item.change.map((c, i) => (
        <details key={`${c.command}-${i}`} className="improve-command">
          <summary><code>{c.command}</code></summary>
          <pre>{shownInput(c.input)}</pre>
        </details>
      ))}
    </section>
  );
}

function CheckLine({ check }: { check: EvalRun }) {
  const t = useT();
  if (check.state === 'running') return <span className="improve-check"><Text type="supporting" color="secondary">{t.evals.checking}</Text></span>;
  const { head, facts } = verdictWords(t, check);
  return (
    <span className={`improve-check ${check.answer.compared?.verdict ?? ''}`}>
      <span className="improve-check-text"><Text weight="semibold">{head}</Text><Text type="supporting" color="secondary" maxLines={1}>{facts.join(' · ')}</Text></span>
      <Button size="sm" variant="ghost" label={t.evals.details} onClick={() => showEvalRun(check.project_id, check.id)} />
    </span>
  );
}

function CheckAction({ item, state, check, isPrimary, isBusy, onDone, notify }: Pick<CardProps, 'item' | 'state' | 'check' | 'onDone' | 'notify'> & { isPrimary: boolean; isBusy: boolean }) {
  const t = useT();
  const [checking, setChecking] = useState(false);
  if (!item.change.length) return null;
  return (
    <>
      <Button variant={isPrimary ? 'primary' : 'secondary'} size="sm" isDisabled={isBusy || check?.state === 'running'} label={t.evals.check} onClick={() => setChecking(true)} />
      {checking && <CheckDialog improvementId={item.id} state={state} onStarted={onDone} onClose={() => setChecking(false)} notify={notify} />}
    </>
  );
}

function RejectAction({ busy, isPrimary, onReject }: { busy: boolean; isPrimary: boolean; onReject: (reason: string) => void }) {
  const t = useT();
  const [writing, setWriting] = useState(false);
  const [reason, setReason] = useState('');
  if (!writing) return <Button variant={isPrimary ? 'primary' : 'secondary'} size="sm" isDisabled={busy} label={t.improve.rejectStart} onClick={() => setWriting(true)} />;
  return (
    <span className="improve-reject">
      <TextArea label={t.improve.reasonLabel} isLabelHidden placeholder={t.improve.reasonPlaceholder} value={reason} onChange={setReason} rows={2} />
      <span className="row">
        <Button variant="primary" size="sm" isDisabled={busy || !reason.trim()} label={t.improve.reject} onClick={() => onReject(reason.trim())} />
        <Button variant="ghost" size="sm" label={t.common.cancel} onClick={() => { setWriting(false); setReason(''); }} />
      </span>
    </span>
  );
}

const firstLine = (text: string) => text.split(/\n/)[0]?.trim() ?? '';

function OpenCard({ item, state, check, onOpen, onDone, notify }: CardProps) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const act = (call: () => Promise<Improvement>, said: (title: string) => string) => {
    setBusy(true);
    call().then((after) => { notify(after.status === 'failed' ? after.result : said(after.title)); onDone(); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  const accept = (withoutEval: boolean) => act(() => command<Improvement>('improvement.accept', { id: item.id, without_eval: withoutEval }), t.improve.accepted);
  const reject = (reason: string) => act(() => command<Improvement>('improvement.reject', { id: item.id, reason }), t.improve.rejected);
  const waits = item.eval === 'needed' || item.eval === 'worse';
  const by = t.improve.from(item.source === 'review' ? t.improve.sources.review : item.source === 'lead' ? t.improve.sources.lead : item.author);
  return (
    <details className={`ask-card improve-card ${item.kind}`}>
      <summary className="ask-card-head">
        <Badge variant={KIND_TONE[item.kind]} label={t.improve.kinds[item.kind]} />
        <span className="ask-card-title"><Text weight="semibold" maxLines={2}>{item.title}</Text></span>
        {item.eval !== 'none' && <Badge variant={EVAL_TONE[item.eval]} label={t.improve.evals[item.eval]} />}
        <span className="ask-card-quick" onClick={(e) => e.preventDefault()}>
          {!waits && <Button size="sm" isDisabled={busy} label={t.improve.accept} onClick={() => accept(false)} />}
        </span>
        <span className="ask-card-gist"><Text type="supporting" color="secondary" maxLines={1}>{firstLine(item.why) || by}</Text></span>
      </summary>
      <div className="ask-card-body">
        <Text type="supporting" color="secondary">{by}</Text>
        {item.why && <section className="improve-part"><Text type="supporting" weight="semibold" color="secondary">{t.improve.why}</Text><Text>{item.why}</Text></section>}
        {item.attempted && <section className="improve-part"><Text type="supporting" weight="semibold" color="secondary">{t.improve.attempted}</Text><Text>{item.attempted}</Text></section>}
        <Evidence item={item} state={state} onOpen={onOpen} />
        <Change item={item} />
        {waits && <Text type="supporting" color="secondary">{item.eval_note || t.improve.evalHint}</Text>}
        {check && <CheckLine check={check} />}
        {item.status === 'failed' && <span className="improve-failed" role="alert"><Text type="supporting" color="inherit">{item.result}</Text></span>}
        <footer className="ask-card-foot">
          {waits ? <Button variant="secondary" size="sm" isDisabled={busy} label={t.improve.acceptNoEval} onClick={() => accept(true)} /> : <Button variant="primary" size="sm" isDisabled={busy} label={t.improve.accept} onClick={() => accept(false)} />}
          <RejectAction busy={busy} isPrimary={waits && !item.change.length} onReject={reject} />
          <CheckAction item={item} state={state} check={check} isPrimary={waits} isBusy={busy} onDone={onDone} notify={notify} />
        </footer>
      </div>
    </details>
  );
}

function Decided({ items }: { items: Improvement[] }) {
  const t = useT();
  if (!items.length) return null;
  return (
    <details className="improve-decided">
      <summary><Text color="secondary">{t.improve.decided(items.length)}</Text></summary>
      <ul>
        {items.map((item) => (
          <li key={item.id}>
            <Badge variant={STATE_TONE[item.status]} label={t.improve.states[item.status]} />
            <Text maxLines={1}>{item.title}</Text>
            <Text type="supporting" color="secondary" maxLines={2}>{[item.decided_by ? t.improve.decidedBy(item.decided_by) : '', item.reason || item.result].filter(Boolean).join(' · ')}</Text>
          </li>
        ))}
      </ul>
    </details>
  );
}

export interface Proposals { items: Improvement[] | null; checks: EvalRun[]; load: () => void }
const isOpen = (item: Improvement) => item.status === 'open' || item.status === 'failed';
export const openProposals = (items: Improvement[] | null) => (items ?? []).filter(isOpen).length;

const proposalLists = sharedLoad((projectId) => command<Improvement[]>('improvement.list', { project_id: projectId }), []);
const checkLists = sharedLoad((projectId) => command<EvalRun[]>('eval.run_list', { project_id: projectId }), []);
const NO_CHECKS: EvalRun[] = [];

export function useProposals(projectId: string, signature: string, notify: (m: string) => void): Proposals {
  const items = useShared(proposalLists, projectId, signature);
  const checks = useShared(checkLists, projectId, signature);
  useToldFailure(items, notify);
  useToldFailure(checks, notify);
  const load = useCallback(() => { proposalLists.reload(projectId); checkLists.reload(projectId); }, [projectId]);
  return { items: items.value ?? null, checks: checks.value ?? NO_CHECKS, load };
}

interface Props { proposals: Proposals; projectId: string; state: State; onOpen: (id: string) => void; notify: (m: string) => void }

export function Improvements({ proposals, projectId, state, onOpen, notify }: Props) {
  const t = useT();
  const { items, checks, load } = proposals;
  const [reviewing, setReviewing] = useState(false);
  const [said, setSaid] = useState('');
  if (!items) return null;
  const open = items.filter(isOpen);
  if (!open.length) return null;
  const decided = items.filter((item) => item.status === 'accepted' || item.status === 'rejected');
  const review = () => {
    setReviewing(true);
    setSaid('');
    command<ImprovementReview>('improvement.review', { project_id: projectId }).then((r) => { setSaid(r.proposed.length || r.tokens ? t.improve.reviewed(r.proposed.length, r.tokens) : r.summary); load(); }).catch((e: Error) => notify(e.message)).finally(() => setReviewing(false));
  };
  return (
    <section className="mine-part improve" aria-label={t.improve.title}>
      <header>
        <Text weight="semibold">{t.improve.title}</Text>
        <Text color="secondary" hasTabularNumbers>{open.length}</Text>
        <span className="spacer" />
        <Button size="sm" variant="ghost" isDisabled={reviewing} label={reviewing ? t.improve.reviewing : t.improve.reviewNow} onClick={review} />
      </header>
      {said && <Text type="supporting" color="secondary">{said}</Text>}
      {open.map((item) => <OpenCard key={item.id} item={item} state={state} check={checks.find((run) => run.improvement_id === item.id)} onOpen={onOpen} onDone={load} notify={notify} />)}
      <Decided items={decided} />
    </section>
  );
}
