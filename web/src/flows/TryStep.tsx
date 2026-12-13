import { useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { api, type State } from '../platform/api';
import { useT } from '../platform/i18n';
import { Pick } from '../platform/Pick';
import type { StageData } from './Flow';
import { StepAnswersProvider, useNoteTried } from './StepValues';
import type { AnswerField } from '../../../server/src/shapes/stepValues.shared';

const TRIED_KINDS = ['request', 'service'];
const RECENT_TASKS = 20;
const DIALOG_WIDTH = 560;
export const canTry = (kind: string) => TRIED_KINDS.includes(kind);

interface Tried { passed: boolean; status: number; sent: string; answer: string; fields: AnswerField[] }
type Result = { tried: Tried } | { failed: string } | null;

export function TryStep({ data, state, projectId }: { data: StageData; state: State; projectId: string | undefined }) {
  const t = useT();
  const noteTried = useNoteTried();
  const [taskId, setTaskId] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result>(null);
  const tasks = state.tasks.filter((x) => !x.archived && (!projectId || x.project_id === projectId)).slice(0, RECENT_TASKS);
  const run = () => {
    setBusy(true);
    api<{ output: Tried }>('/commands/pipeline.try_step', 'POST', { type: data.kind, name: data.name, settings: data.settings ?? {}, ...(taskId ? { task_id: taskId } : {}) })
      .then((r) => { setResult({ tried: r.output }); noteTried(data.name, r.output.fields); })
      .catch((e: Error) => setResult({ failed: e.message }))
      .finally(() => setBusy(false));
  };
  return (
    <section className="ndv-section">
      <h3 className="ndv-section-title">{t.flow.trial.title}</h3>
      <div className="set-card try-step">
        <Text type="supporting" color="secondary">{t.flow.trial.about}</Text>
        <div className="try-step-row">
          <Pick label={t.flow.trial.task} value={taskId} options={[{ value: '', label: t.flow.trial.noTask }, ...tasks.map((x) => ({ value: x.id, label: x.title }))]} onChange={setTaskId} />
          <Button size="sm" label={t.flow.trial.run} isLoading={busy} onClick={run} />
        </div>
        {result && 'failed' in result && <Text type="supporting" color="secondary">{result.failed}</Text>}
        {result && 'tried' in result && (
          <div className="try-step-result" role="status">
            <Badge variant={result.tried.passed ? 'success' : 'error'} label={result.tried.passed ? t.flow.trial.passed(result.tried.status) : t.flow.trial.refused(result.tried.status)} />
            <pre>{result.tried.sent}</pre>
            <pre>{result.tried.answer}</pre>
            {result.tried.fields.length > 0 && <Text type="supporting" color="secondary">{t.flow.trial.fieldsKept(result.tried.fields.length)}</Text>}
          </div>
        )}
      </div>
    </section>
  );
}

export function TryStepDialog({ data, state, projectId, pipelineId, onClose }: { data: StageData; state: State; projectId: string | undefined; pipelineId: string | null; onClose: () => void }) {
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="info" width={DIALOG_WIDTH} maxHeight="86dvh" padding={4}>
      <DialogHeader title={data.name} onOpenChange={onClose} />
      <StepAnswersProvider pipelineId={pipelineId}><TryStep data={data} state={state} projectId={projectId} /></StepAnswersProvider>
    </Dialog>
  );
}
