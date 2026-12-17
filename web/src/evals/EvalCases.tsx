import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { command, type EvalCase, type EvalCaseCheck, type EvalCaseState, type EvalCommandCheck, type EvalPathCheck, type EvalPathRule, type State } from '../platform/api';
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

const RULES: EvalPathRule[] = ['not_called', 'called', 'at_most'];
const ruleOf = (value: string | null): EvalPathRule => RULES.find((rule) => rule === value) ?? 'not_called';

function CommandRow({ check, isFirst, onChange }: { check: EvalCommandCheck; isFirst: boolean; onChange: (check: EvalCaseCheck) => void }) {
  const t = useT();
  return (
    <li>
      <TextInput size="sm" label={t.evals.checkName} isLabelHidden={!isFirst} value={check.name} onChange={(name) => onChange({ ...check, name })} />
      <TextInput size="sm" label={t.evals.checkCommand} isLabelHidden={!isFirst} value={check.command} onChange={(command) => onChange({ ...check, command })} />
      {check.files.length > 0 && <Text type="supporting" color="secondary">{t.evals.placesFiles(check.files.join(', '))}</Text>}
      <Switch size="sm" label={t.evals.infoOnly} value={check.info} onChange={(info) => onChange({ ...check, info })} />
    </li>
  );
}

function PathRow({ check, onChange, onRemove }: { check: EvalPathCheck; onChange: (check: EvalCaseCheck) => void; onRemove: () => void }) {
  const t = useT();
  return (
    <li className="eval-path">
      <TextInput size="sm" label={t.evals.checkName} value={check.name} onChange={(name) => onChange({ ...check, name })} />
      <TextInput size="sm" label={t.evals.checkTool} value={check.tool} onChange={(tool) => onChange({ ...check, tool })} />
      <Selector size="sm" label={t.evals.checkRule} value={check.rule} options={RULES.map((rule) => ({ value: rule, label: t.evals.rules[rule] }))} onChange={(rule) => onChange({ ...check, rule: ruleOf(rule) })} />
      {check.rule === 'at_most' && <NumberInput size="sm" label={t.evals.checkCount} value={check.count} min={0} onChange={(count) => onChange({ ...check, count: count ?? 0 })} />}
      <TextInput size="sm" label={t.evals.checkArgument} isOptional value={check.argument} onChange={(argument) => onChange({ ...check, argument })} />
      <TextInput size="sm" label={t.evals.checkEquals} isOptional value={check.equals} onChange={(equals) => onChange({ ...check, equals })} />
      <span className="eval-path-remove"><Switch size="sm" label={t.evals.infoOnly} value={check.info} onChange={(info) => onChange({ ...check, info })} /><Button size="sm" variant="ghost" label={t.evals.removeCheck} onClick={onRemove} /></span>
    </li>
  );
}

function ChecksEditor({ checks, onChange }: { checks: EvalCaseCheck[]; onChange: (checks: EvalCaseCheck[]) => void }) {
  const t = useT();
  const changed = (at: number, next: EvalCaseCheck) => onChange(checks.map((check, i) => (i === at ? next : check)));
  const firstCommand = checks.findIndex((check) => check.kind === 'command');
  const addPath = () => onChange([...checks, { kind: 'path', name: t.evals.pathName, info: false, tool: 'command', rule: 'not_called', count: 0, argument: 'name', equals: 'task.delete' }]);
  return (
    <>
      <ol className="eval-checks">
        {checks.map((check, i) => (check.kind === 'command'
          ? <CommandRow key={`c${i}`} check={check} isFirst={i === firstCommand} onChange={(next) => changed(i, next)} />
          : <PathRow key={`p${i}`} check={check} onChange={(next) => changed(i, next)} onRemove={() => onChange(checks.filter((_, at) => at !== i))} />))}
      </ol>
      <Text type="supporting" color="secondary">{t.evals.pathHint}</Text>
      <span><Button size="sm" variant="secondary" label={t.evals.addPath} onClick={addPath} /></span>
    </>
  );
}

function CaseBody({ item, onOpenTask, notify }: Omit<CaseProps, 'state'>) {
  const t = useT();
  const [request, setRequest] = useState(item.request);
  const [checks, setChecks] = useState(item.checks);
  const [rubric, setRubric] = useState(item.rubric.join('\n'));
  const [busy, setBusy] = useState(false);
  const act = (work: Promise<unknown>, said: string) => { setBusy(true); work.then(() => notify(said)).catch((e: Error) => notify(e.message)).finally(() => setBusy(false)); };
  const save = () => act(command('eval.case_update', { id: item.id, request, checks: checks.map((check) => (check.kind === 'command' ? { kind: 'command', name: check.name, info: check.info, command: check.command } : check)), rubric: linesOf(rubric) }), t.evals.saved);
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
