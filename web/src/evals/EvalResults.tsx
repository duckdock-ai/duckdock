import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { dollarsText } from '../../../server/src/shapes/budget.shared';
import { command, type EvalResults as Results, type EvalRun, type EvalShownTrial, type EvalTranscript, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { weightedCount } from '../platform/PulseNote';
import { PERCENT } from '../platform/units';

const TRANSCRIPT_WIDTH = 760;
const points = (n: number) => `${n > 0 ? '+' : ''}${Math.round(n * PERCENT)}`;
const percent = (n: number) => String(Math.round(n * PERCENT));
const armName = (t: Dict, arm: string) => t.evals.arms[arm] ?? arm;
const whenOf = (t: Dict, at: number) => new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const costOf = (t: Dict, run: EvalRun) => t.evals.cost(run.dollars ? dollarsText(run.dollars.spent) : weightedCount(t, run.spent));

function verdictWords(t: Dict, results: Results): { head: string; facts: string[] } {
  const [before = '', after] = results.run.arms;
  const share = (arm: string | undefined) => results.shares[arm ?? ''];
  const passed = (arm: string | undefined) => { const one = share(arm); return one ? t.evals.passedOf(Math.round(one.passed), one.of) : ''; };
  const tail = [costOf(t, results.run), results.not_run ? t.evals.notRun(results.not_run) : ''];
  const compared = results.compared;
  if (!compared || !after) {
    const one = share(before);
    return { head: t.evals.verdict.single(passed(before)), facts: [one ? t.evals.shareSpan(percent(one.low), percent(one.high)) : '', ...tail].filter(Boolean) };
  }
  const difference = t.evals.difference(points(compared.value), points(compared.low), points(compared.high));
  const sides = `${armName(t, after)}: ${passed(after)} · ${armName(t, before)}: ${passed(before)}`;
  if (compared.verdict === 'unclear') return { head: t.evals.verdict.unclear(compared.more), facts: [sides, difference, ...tail].filter(Boolean) };
  return { head: t.evals.verdict[compared.verdict](passed(after), passed(before)), facts: [difference, ...tail].filter(Boolean) };
}

function Verdict({ results }: { results: Results }) {
  const t = useT();
  const { head, facts } = verdictWords(t, results);
  const tone = results.compared?.verdict ?? 'single';
  return (
    <section className={`eval-verdict ${tone}`} aria-live="polite">
      {results.run.state === 'running' && <Text type="supporting" color="secondary">{t.evals.verdict.running}</Text>}
      <Text size="lg" weight="semibold">{head}</Text>
      <Text color="secondary">{facts.join(' · ')}</Text>
      {results.run.note && <Text type="supporting" color="secondary">{results.run.note}</Text>}
    </section>
  );
}

interface Opened { caseId: string; title: string; arm: string; trial: EvalShownTrial }

function TrialDots({ trials, onOpen }: { trials: EvalShownTrial[]; onOpen: (trial: EvalShownTrial) => void }) {
  const t = useT();
  if (!trials.length) return <Text type="supporting" color="secondary">{t.evals.notRunCell}</Text>;
  return (
    <span className="eval-dots">
      {trials.map((trial) => {
        const label = trial.infra ? t.evals.trialInfra : trial.passed ? t.evals.trialPassed : t.evals.trialFailed;
        return (
          <button key={trial.rep} type="button" className="eval-dot" aria-label={`${label} · ${trial.rep}`} title={label} onClick={() => onOpen(trial)}>
            <StatusDot variant={trial.infra ? 'neutral' : trial.passed ? 'success' : 'error'} label={label} />
          </button>
        );
      })}
    </span>
  );
}

function TrialDialog({ runId, opened, onClose, notify }: { runId: string; opened: Opened; onClose: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [transcript, setTranscript] = useState<EvalTranscript | null>(null);
  useEffect(() => {
    command<EvalTranscript>('eval.trial', { run_id: runId, case_id: opened.caseId, arm: opened.arm, rep: opened.trial.rep }).then(setTranscript).catch((e: Error) => notify(e.message));
  }, [runId, opened, notify]);
  return (
    <Dialog isOpen onOpenChange={(isOpen) => !isOpen && onClose()} width={TRANSCRIPT_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.evals.trialTitle(opened.title, armName(t, opened.arm), opened.trial.rep)} onOpenChange={onClose} />
      <div className="eval-trial">
        <section className="eval-part">
          <Text type="supporting" weight="semibold" color="secondary">{t.evals.reasons}</Text>
          <ul className="eval-reasons">
            {opened.trial.reasons.map((reason) => (
              <li key={reason.text}><StatusDot variant={reason.info ? 'neutral' : reason.passed ? 'success' : 'error'} label={reason.passed ? t.evals.trialPassed : t.evals.trialFailed} /><Text>{reason.info ? `${reason.text} · ${t.evals.infoMark}` : reason.text}</Text></li>
            ))}
            {opened.trial.error && <li><StatusDot variant="neutral" label={t.evals.trialInfra} /><Text>{opened.trial.error}</Text></li>}
          </ul>
        </section>
        <section className="eval-part">
          <Text type="supporting" weight="semibold" color="secondary">{t.evals.feed}</Text>
          {transcript && !transcript.events.length && <Text color="secondary">{t.evals.noFeed}</Text>}
          <ol className="eval-feed">
            {(transcript?.events ?? []).map((event, i) => (
              <li key={`${i}-${event.kind}`} className={event.kind}>
                <Text type="supporting" weight="semibold" color="secondary">{event.actor}</Text>
                <Text>{event.text}</Text>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Dialog>
  );
}

function ResultTable({ results, onOpen }: { results: Results; onOpen: (opened: Opened) => void }) {
  const t = useT();
  return (
    <table className="eval-table">
      <thead><tr><th scope="col"><Text type="supporting" color="secondary">{t.evals.tableExample}</Text></th>{results.run.arms.map((arm) => <th key={arm} scope="col"><Text type="supporting" color="secondary">{armName(t, arm)}</Text></th>)}</tr></thead>
      <tbody>
        {results.cases.map((row) => (
          <tr key={row.id} className={row.differs ? 'differs' : ''}>
            <th scope="row"><span className="eval-table-title"><Text maxLines={2}>{row.title}</Text>{row.differs && <Text type="supporting" color="secondary">{t.evals.differs}</Text>}</span></th>
            {results.run.arms.map((arm) => <td key={arm}><TrialDots trials={row.arms[arm] ?? []} onOpen={(trial) => onOpen({ caseId: row.id, title: row.title, arm, trial })} /></td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function EvalResults({ runId, state, onBack, notify }: { runId: string; state: State; onBack: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [results, setResults] = useState<Results | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  useEffect(() => {
    let live = true;
    command<Results>('eval.results', { id: runId }).then((got) => { if (live) setResults(got); }).catch((e: Error) => notify(e.message));
    return () => { live = false; };
  }, [runId, state, notify]);
  return (
    <>
      <header className="evals-top">
        <span><Button size="sm" variant="ghost" label={t.evals.back} onClick={onBack} /></span>
        {results && <Text size="xl" weight="semibold">{t.evals.checkOf(whenOf(t, results.run.started))}</Text>}
        {results && <Text color="secondary">{[results.run.model, results.run.started_by].filter(Boolean).join(' · ')}</Text>}
        {results && results.run.state !== 'running' && <span><Button size="sm" variant="secondary" label={t.evals.regrade} onClick={() => { command('eval.regrade', { id: runId }).catch((e: Error) => notify(e.message)); }} /></span>}
      </header>
      {results && <Verdict results={results} />}
      {results && <section className="evals-panel"><ResultTable results={results} onOpen={setOpened} /></section>}
      {opened && <TrialDialog runId={runId} opened={opened} onClose={() => setOpened(null)} notify={notify} />}
    </>
  );
}
