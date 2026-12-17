import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { command, type EvalCase, type EvalCaseCheck, type EvalCaseState, type State } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT } from '../platform/i18n';
import { TitledPart } from '../platform/TitledPart';

const SHORT_SHA = 7;
const STATE_DOT: Record<EvalCaseState, 'success' | 'warning' | 'accent' | 'error'> = { ready: 'success', draft: 'warning', checking: 'accent', flaky: 'error' };
const linesOf = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean);

interface CaseProps { item: EvalCase; state: State; onOpenTask: (id: string) => void; notify: (m: string) => void }

function CaseMeta({ item, state }: Pick<CaseProps, 'item' | 'state'>) {
  const t = useT();
  const pipeline = state.pipelines.find((p) => p.id === item.pipeline_id)?.name;
  const agent = state.agents.find((a) => a.id === item.agent_id)?.name;
  const parts = [t.evals.states[item.state], t.evals.startsAt(item.start_commit.slice(0, SHORT_SHA)), t.evals.checksCount(item.checks.length), item.reference_files.length ? '' : t.evals.noReference, pipeline ?? agent ?? ''].filter(Boolean);
  return <Text type="supporting" color="secondary" maxLines={1}>{parts.join(' · ')}</Text>;
}

function ChecksEditor({ checks, onChange }: { checks: EvalCaseCheck[]; onChange: (checks: EvalCaseCheck[]) => void }) {
  const t = useT();
  const changed = (at: number, field: 'name' | 'command', value: string) => onChange(checks.map((check, i) => (i === at ? { ...check, [field]: value } : check)));
  return (
    <ol className="eval-checks">
      {checks.map((check, i) => (
        <li key={`${i}-${check.files.join(',')}`}>
          <TextInput size="sm" label={t.evals.checkName} isLabelHidden={i > 0} value={check.name} onChange={(value) => changed(i, 'name', value)} />
          <TextInput size="sm" label={t.evals.checkCommand} isLabelHidden={i > 0} value={check.command} onChange={(value) => changed(i, 'command', value)} />
          {check.files.length > 0 && <Text type="supporting" color="secondary">{t.evals.placesFiles(check.files.join(', '))}</Text>}
        </li>
      ))}
    </ol>
  );
}

function CaseBody({ item, onOpenTask, notify }: Omit<CaseProps, 'state'>) {
  const t = useT();
  const [request, setRequest] = useState(item.request);
  const [checks, setChecks] = useState(item.checks);
  const [rubric, setRubric] = useState(item.rubric.join('\n'));
  const [busy, setBusy] = useState(false);
  const act = (work: Promise<unknown>, said: string) => { setBusy(true); work.then(() => notify(said)).catch((e: Error) => notify(e.message)).finally(() => setBusy(false)); };
  const save = () => act(command('eval.case_update', { id: item.id, request, checks: checks.map(({ name, command: run }) => ({ name, command: run })), rubric: linesOf(rubric) }), t.evals.saved);
  const remove = async () => { if (await ask(t.evals.removeConfirm, t.evals.remove)) act(command('eval.case_delete', { id: item.id }), t.evals.remove); };
  return (
    <div className="eval-case-body">
      {item.check_note && (
        <section className={`eval-note ${item.state}`} aria-label={t.evals.note}>
          <Text type="supporting" weight="semibold" color="secondary">{t.evals.note}</Text>
          <Text>{item.check_note}</Text>
        </section>
      )}
      <TextArea label={t.evals.request} description={t.evals.requestHint} value={request} onChange={setRequest} rows={5} />
      <section className="eval-part">
        <Text type="supporting" weight="semibold" color="secondary">{t.evals.checks}</Text>
        <ChecksEditor checks={checks} onChange={setChecks} />
      </section>
      <TextArea label={t.evals.rubric} description={t.evals.rubricHint} value={rubric} onChange={setRubric} rows={3} />
      {item.reference_files.length > 0 && (
        <section className="eval-part">
          <Text type="supporting" weight="semibold" color="secondary">{t.evals.reference}</Text>
          <Text type="supporting" color="secondary">{t.evals.referenceHint(item.reference_files.length)}</Text>
          <ul className="eval-files">{item.reference_files.map((file) => <li key={file}><code>{file}</code></li>)}</ul>
        </section>
      )}
      <footer className="eval-case-foot">
        <Button variant="primary" size="sm" isDisabled={busy || item.state === 'checking'} label={t.evals.save} onClick={save} />
        <Button variant="secondary" size="sm" isDisabled={busy || item.state === 'checking'} label={t.evals.checkAgain} onClick={() => act(command('eval.case_check', { id: item.id }), t.evals.saved)} />
        {item.task_id && <Button variant="ghost" size="sm" label={t.evals.openTask} onClick={() => item.task_id && onOpenTask(item.task_id)} />}
        <span className="spacer" />
        <Button variant="ghost" size="sm" isDisabled={busy} label={t.evals.remove} onClick={() => void remove()} />
      </footer>
    </div>
  );
}

function CaseRow({ item, state, onOpenTask, notify }: CaseProps) {
  const t = useT();
  return (
    <li>
      <details className="eval-case">
        <summary>
          <StatusDot variant={STATE_DOT[item.state]} label={t.evals.states[item.state]} isPulsing={item.state === 'checking'} />
          <span className="eval-case-text">
            <Text weight="semibold" maxLines={1}>{item.title}</Text>
            <CaseMeta item={item} state={state} />
          </span>
        </summary>
        <CaseBody key={item.updated} item={item} onOpenTask={onOpenTask} notify={notify} />
      </details>
    </li>
  );
}

export function EvalCases({ cases, state, onOpenTask, notify }: { cases: EvalCase[]; state: State; onOpenTask: (id: string) => void; notify: (m: string) => void }) {
  const t = useT();
  return (
    <TitledPart className="evals-panel" title={t.evals.cases} hint={t.evals.casesHint}>
      {cases.length
        ? <ul className="eval-cases">{cases.map((item) => <CaseRow key={item.id} item={item} state={state} onOpenTask={onOpenTask} notify={notify} />)}</ul>
        : <Text color="secondary">{t.evals.empty}</Text>}
    </TitledPart>
  );
}
