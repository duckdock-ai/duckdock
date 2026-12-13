import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { command } from '../platform/api';
import { useT } from '../platform/i18n';
import { outcomeText } from './Flow';

interface Walked { step: string; outcome: string; next?: string; rework?: boolean; stuck?: string }
interface Walk { path: Walked[]; at: { name: string; person: boolean; outcomes: string[]; loops: number } | null; ended: string | null }
const DONE = 'done';

export function TryRun({ pipelineId, projectId, onClose, notify }: { pipelineId: string; projectId: string | undefined; onClose: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [outcomes, setOutcomes] = useState<string[]>([]);
  const [walk, setWalk] = useState<Walk | null>(null);
  useEffect(() => {
    command<Walk>('pipeline.try_run', { id: pipelineId, outcomes, ...(projectId ? { project_id: projectId } : {}) }).then(setWalk).catch((e: Error) => notify(e.message));
  }, [pipelineId, projectId, outcomes, notify]);
  const ending = walk?.ended === DONE ? t.pipelines.tryDone : walk?.ended ? t.pipelines.tryStuck(walk.ended) : '';
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="info" width={520} maxHeight="80dvh" padding={4}>
      <DialogHeader title={t.pipelines.tryTitle} subtitle={t.pipelines.tryHint} onOpenChange={onClose} />
      <ol className="try-run">
        {walk?.path.map((step, i) => (
          <li key={`${i} ${step.step}`} className={step.stuck ? 'stuck' : step.rework ? 'rework' : ''}>
            <Text weight="semibold">{step.step}</Text>
            <Text type="supporting" color="secondary">{outcomeText(t, step.outcome)} → {step.stuck ? t.pipelines.tryStuck(step.stuck) : step.next === DONE ? t.pipelines.tryEnd : step.next}</Text>
          </li>
        ))}
        {walk?.at && (
          <li className="here">
            <Text weight="semibold">{walk.at.name}</Text>
            <Text type="supporting" color="secondary">{walk.at.person ? t.pipelines.tryPerson : t.pipelines.tryPick}{walk.at.loops ? ` · ${t.common.reworks(walk.at.loops)}` : ''}</Text>
            <div className="row">{walk.at.outcomes.map((o) => <Button key={o} size="sm" variant="secondary" label={outcomeText(t, o)} onClick={() => setOutcomes([...outcomes, o])} />)}</div>
          </li>
        )}
      </ol>
      {ending && <div className={`try-end ${walk?.ended === DONE ? 'ok' : 'bad'}`}><Text weight="semibold" color="inherit">{ending}</Text></div>}
      <div className="row end">
        <Button variant="ghost" label={t.pipelines.tryBack} isDisabled={!outcomes.length} onClick={() => setOutcomes(outcomes.slice(0, -1))} />
        <Button variant="secondary" label={t.pipelines.tryAgain} isDisabled={!outcomes.length} onClick={() => setOutcomes([])} />
      </div>
    </Dialog>
  );
}
