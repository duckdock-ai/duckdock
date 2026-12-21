import { Button } from '@astryxdesign/core/Button';
import type { SetupStepId } from '../../../server/src/admin/setup.shared';
import { SETUP_STATE } from '../../../server/src/admin/setup.shared';
import type { Section } from '../../../server/src/platform/screens.shared';
import { putIntroAway, SetupChecklist, useSetup, type SetupAction } from '../platform/SetupChecklist';
import { useT } from '../platform/i18n';

const PERCENT = 100;

interface Props { stamp: string; onAddProject: () => void; onSettings: (section: Section) => void; onKnowledge: () => void; onIntro: () => void; notify: (m: string) => void }

export function GettingStarted({ stamp, onAddProject, onSettings, onKnowledge, onIntro, notify }: Props) {
  const words = useT().setup;
  const intro = useT().firstRun;
  const { status, load, recheck } = useSetup(stamp);
  if (!status || status.ready || status.later) return null;
  const required = status.steps.filter((s) => s.required);
  const done = required.filter((s) => s.state === SETUP_STATE.done).length;
  const later = () => { putIntroAway(true).then(load).catch((e: Error) => notify(e.message)); };
  const actions: Partial<Record<SetupStepId, SetupAction>> = {
    agent: { label: words.openModels, run: () => onSettings('models') },
    project: { label: words.addProject, run: onAddProject },
    terms: { label: words.openSearch, run: onKnowledge },
    vectors: { label: words.openSearch, run: onKnowledge },
  };
  return (
    <section className="setup compact" aria-label={words.title}>
      <header className="setup-head">
        <div>
          <h1>{words.title}</h1>
          <p>{words.about}</p>
        </div>
        <span className="setup-count">{words.progress(done, required.length)}</span>
      </header>
      <div className="setup-bar" role="progressbar" aria-valuemin={0} aria-valuemax={required.length} aria-valuenow={done}><span style={{ width: `${required.length ? (done / required.length) * PERCENT : PERCENT}%` }} /></div>
      <SetupChecklist steps={status.steps} actions={actions} onChecked={recheck} />
      <footer className="setup-foot"><Button variant="ghost" size="sm" label={words.later} onClick={later} /><Button variant="secondary" size="sm" label={intro.continueIntro} onClick={onIntro} /></footer>
    </section>
  );
}
