import { Button } from '@astryxdesign/core/Button';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { dollarsText } from '../../../server/src/shapes/budget.shared';
import { command, type EvalRun, type EvalRunState } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { weightedCount } from '../platform/PulseNote';
import { TitledPart } from '../platform/TitledPart';

const RUN_DOT: Record<EvalRunState, 'accent' | 'success' | 'neutral' | 'error'> = { running: 'accent', done: 'success', stopped: 'neutral', failed: 'error' };

const whenOf = (t: Dict, at: number) => new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const spentOf = (t: Dict, run: EvalRun) => (run.dollars ? t.evals.spentOf(dollarsText(run.dollars.spent), dollarsText(run.dollars.budget)) : t.evals.spentOf(weightedCount(t, run.spent), weightedCount(t, run.budget)));

function RunRow({ run, notify }: { run: EvalRun; notify: (m: string) => void }) {
  const t = useT();
  const facts = [t.evals.runStates[run.state], whenOf(t, run.started), t.evals.runLine(run.case_ids.length, run.trials), spentOf(t, run), run.budget_hit ? t.evals.budgetHit : '', run.model].filter(Boolean);
  return (
    <li className="eval-run">
      <StatusDot variant={RUN_DOT[run.state]} label={t.evals.runStates[run.state]} isPulsing={run.state === 'running'} />
      <span className="eval-case-text">
        <Text type="supporting" color="secondary" maxLines={1}>{facts.join(' · ')}</Text>
        {run.note && <Text type="supporting" color="secondary" maxLines={2}>{run.note}</Text>}
      </span>
      {run.state === 'running' && <Button size="sm" variant="secondary" label={t.evals.stop} onClick={() => { command('eval.run_stop', { id: run.id }).catch((e: Error) => notify(e.message)); }} />}
    </li>
  );
}

export function EvalRuns({ runs, notify }: { runs: EvalRun[]; notify: (m: string) => void }) {
  const t = useT();
  if (!runs.length) return null;
  return (
    <TitledPart className="evals-panel" title={t.evals.runs} hint={t.evals.runsHint}>
      <ul className="eval-runs">{runs.map((run) => <RunRow key={run.id} run={run} notify={notify} />)}</ul>
    </TitledPart>
  );
}
