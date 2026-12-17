import { useEffect, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { command, type EvalCase, type EvalRun, type Project, type State } from '../platform/api';
import { useT } from '../platform/i18n';
import { EvalCases } from './EvalCases';
import { EvalResults } from './EvalResults';
import { EvalRuns } from './EvalRuns';

interface Props { project: Project; state: State; shown: string | null; onShow: (run: string | null) => void; onOpenTask: (id: string) => void; notify: (m: string) => void }

export function EvalsPage({ project, state, shown, onShow, onOpenTask, notify }: Props) {
  const t = useT();
  const [cases, setCases] = useState<EvalCase[] | null>(null);
  const [runs, setRuns] = useState<EvalRun[]>([]);
  useEffect(() => {
    let live = true;
    command<EvalCase[]>('eval.case_list', { project_id: project.id }).then((got) => { if (live) setCases(got); }).catch((e: Error) => notify(e.message));
    command<EvalRun[]>('eval.run_list', { project_id: project.id }).then((got) => { if (live) setRuns(got); }).catch((e: Error) => notify(e.message));
    return () => { live = false; };
  }, [project.id, state, notify]);
  if (shown) return <main className="evals-page"><EvalResults runId={shown} state={state} onBack={() => onShow(null)} notify={notify} /></main>;
  return (
    <main className="evals-page">
      <header className="evals-top">
        <Text size="xl" weight="semibold">{t.evals.title}</Text>
        <Text color="secondary">{t.evals.hint}</Text>
      </header>
      <EvalRuns runs={runs} onOpen={onShow} notify={notify} />
      {cases && <EvalCases cases={cases} state={state} onOpenTask={onOpenTask} notify={notify} />}
    </main>
  );
}
