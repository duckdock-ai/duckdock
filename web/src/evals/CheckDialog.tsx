import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { dollarsText } from '../../../server/src/shapes/budget.shared';
import { command, type EvalEstimate, type EvalRun, type State } from '../platform/api';
import { useT } from '../platform/i18n';
import { weightedCount } from '../platform/PulseNote';

const DIALOG_WIDTH = 520;
const modelsOf = (text: string) => text.split(/[\s,]+/).map((one) => one.trim()).filter(Boolean);

interface Props { improvementId: string; state: State; onStarted: (run: EvalRun) => void; onClose: () => void; notify: (m: string) => void }

export function CheckDialog({ improvementId, state, onStarted, onClose, notify }: Props) {
  const t = useT();
  const working = state.connections.filter((one) => one.ok);
  const [connectionId, setConnectionId] = useState(working[0]?.id ?? '');
  const [model, setModel] = useState('');
  const [priced, setPriced] = useState<{ key: string; estimate: EvalEstimate } | null>(null);
  const [budget, setBudget] = useState<number | null>(null);
  const [refused, setRefused] = useState<{ key: string; said: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = `${connectionId}:${model}`;
  useEffect(() => {
    let live = true;
    command<EvalEstimate>('improvement.check_estimate', { id: improvementId, ...(connectionId ? { connection_id: connectionId } : {}), ...(model ? { model } : {}) })
      .then((got) => { if (live) { setPriced({ key, estimate: got }); setBudget(got.budget_dollars); } }).catch((e: Error) => { if (live) setRefused({ key, said: e.message }); });
    return () => { live = false; };
  }, [improvementId, connectionId, model, key]);
  const estimate = priced?.key === key ? priced.estimate : null;
  const models = modelsOf(working.find((one) => one.id === connectionId)?.models ?? '');
  const cost = estimate ? (estimate.dollars !== null ? dollarsText(estimate.dollars) : weightedCount(t, estimate.weighted)) : '';
  const start = () => {
    setBusy(true);
    command<EvalRun>('improvement.check', { id: improvementId, ...(connectionId ? { connection_id: connectionId } : {}), ...(model ? { model } : {}), ...(budget ? { budget_dollars: budget } : {}) })
      .then((run) => { notify(t.evals.started); onStarted(run); onClose(); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return (
    <Dialog isOpen onOpenChange={(isOpen) => !isOpen && onClose()} purpose="form" width={DIALOG_WIDTH} padding={4}>
      <DialogHeader title={t.evals.checkTitle} onOpenChange={onClose} />
      <div className="eval-check-form">
        <Text color="secondary">{t.evals.checkHint}</Text>
        <Selector label={t.evals.connection} value={connectionId} options={working.map((one) => ({ value: one.id, label: one.name }))} onChange={(value) => setConnectionId(value ?? '')} />
        {models.length > 1 && <Selector label={t.evals.model} value={model || (models[0] ?? '')} options={models.map((one) => ({ value: one, label: one }))} onChange={(value) => setModel(value ?? '')} />}
        {refused?.key === key && <span className="improve-failed" role="alert"><Text color="inherit">{refused.said}</Text></span>}
        {estimate && <Text size="lg" weight="semibold">{t.evals.about(cost, estimate.cases)}</Text>}
        {estimate && estimate.budget_dollars !== null && <NumberInput label={t.evals.budget} value={budget} min={0} onChange={setBudget} />}
        {estimate && estimate.budget_dollars === null && <Text type="supporting" color="secondary">{t.evals.budgetTokens(weightedCount(t, estimate.budget_weighted))}</Text>}
        <footer className="eval-case-foot">
          <span className="spacer" />
          <Button variant="primary" isDisabled={busy || !estimate} label={t.evals.start} onClick={start} />
        </footer>
      </div>
    </Dialog>
  );
}
