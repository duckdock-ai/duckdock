import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import type { Starter } from '../../../server/src/projects/starters.shared';
import { command } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { showView } from '../platform/route';
import { PlanBody } from '../projects/ProcessFile';
import { useFirstSteps, type Reading } from './firstSteps';

function useStarters(projectId: string): Starter[] {
  const [got, setGot] = useState<{ id: string; starters: Starter[] } | null>(null);
  useEffect(() => {
    let current = true;
    command<{ starters: Starter[] }>('project.starters', { id: projectId }).then((r) => { if (current) setGot({ id: projectId, starters: r.starters }); }).catch(() => undefined);
    return () => { current = false; };
  }, [projectId]);
  return got?.id === projectId ? got.starters : [];
}

function ReadingLine({ reading }: { reading: Reading }) {
  const words = useT().chat.firstSteps;
  if (reading.at === 'reading') return <span className="first-step"><Spinner size="sm" /><span className="first-step-text"><Text type="supporting" color="secondary">{words.reading(reading.files)}</Text></span></span>;
  if (reading.at === 'failed') return <span className="first-step"><NavIcon name="close" /><span className="first-step-text"><Text type="supporting" color="secondary">{words.readFailed(reading.detail)}</Text></span></span>;
  return (
    <span className="first-step">
      <NavIcon name="check" />
      <span className="first-step-text"><Text type="supporting" color="secondary">{words.read(reading.files)}</Text></span>
      <Button size="sm" variant="ghost" label={words.openKnowledge} onClick={() => showView('memory')} />
    </span>
  );
}

export function FirstAsks({ projectId, onPost }: { projectId: string; onPost: (text: string) => void }) {
  const t = useT();
  const words = t.chat.firstSteps;
  const starters = useStarters(projectId);
  const { reading, plan } = useFirstSteps(projectId);
  const [planShown, setPlanShown] = useState(false);
  return (
    <>
      {starters.length > 0 && (
        <div className="first-asks" role="list" aria-label={words.startersAria}>
          {starters.map((one) => <Button key={one} size="sm" variant="secondary" label={words.starters[one].label} onClick={() => onPost(words.starters[one].text)} />)}
        </div>
      )}
      {(reading || plan) && (
        <div className="first-steps">
          {reading && <ReadingLine reading={reading} />}
          {plan && (
            <span className="first-step">
              <NavIcon name="check" />
              <span className="first-step-text"><Text type="supporting" color="secondary">{words.processTaken(plan.items.length)}</Text></span>
              <Button size="sm" variant="ghost" label={planShown ? words.hidePlan : words.seePlan} onClick={() => setPlanShown(!planShown)} />
            </span>
          )}
          {plan && planShown && <PlanBody plan={plan} />}
        </div>
      )}
    </>
  );
}
