import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type State } from '../platform/api';
import { ask } from '../platform/confirm';
import { FormCard, FormList } from '../platform/FormList';
import { useT, type Dict } from '../platform/i18n';
import { addSettingsPart, type SettingsPartProps } from '../platform/settingsParts';
import { commandFields } from '../../../server/src/flows/commandFields.shared';
import { checksOf, type Check } from '../../../server/src/shapes/condition.shared';
import { eventFields, TASK_EVENT_NAMES } from '../../../server/src/shapes/taskEvents.shared';
import { eventPlace, hasPlace } from '../../../server/src/shapes/stepValues.shared';
import { ConditionChecks } from './ConditionChecks';
import { kindText } from './Flow';
import { kindOfParam } from './paramKinds';
import { ParamField } from './ParamField';
import { TaskFieldsProvider, type ValueSection } from './StepValues';
import { RiskPlaces } from './RiskPlaces';
import { RuleSets } from './RuleSets';

export interface RuleShown { id: string; name: string; event: string; checks: Check[]; combine: string; command: string; input: Record<string, string>; decides: boolean; position: number; off: boolean; turned_on_by: string; from_set: string }
export interface Offered { name: string; description: string; decides: boolean }
interface ReportRow { id: string; took: number; would: number; people: number; undone: number }
interface Report { days: number; rules: ReportRow[] }
export type RuleOwner = { project_id: string } | { set_id: string };
type Draft = Omit<RuleShown, 'id' | 'turned_on_by' | 'from_set' | 'checks'> & { id?: string; checks: string };

const COMBINES = ['all', 'any'] as const;
export const draftOf = (rule: RuleShown): Draft => ({ id: rule.id, name: rule.name, event: rule.event, checks: JSON.stringify(rule.checks), combine: rule.combine, command: rule.command, input: rule.input, decides: rule.decides, position: rule.position, off: rule.off });
const blank = (name: string, position: number): Draft => ({ name, event: 'task.waits', checks: '[]', combine: 'all', command: '', input: {}, decides: false, position, off: false });

export function useOffered(): Offered[] {
  const [offered, setOffered] = useState<Offered[]>([]);
  useEffect(() => { api<{ output: Offered[] }>('/commands/rule.commands', 'POST', {}).then((r) => setOffered(r.output)).catch(() => setOffered([])); }, []);
  return offered;
}

function useInputFields(command: string): string[] {
  const [read, setRead] = useState<{ of: string; ids: string[] } | null>(null);
  useEffect(() => {
    if (!command) return undefined;
    let alive = true;
    api<{ output: unknown }>(`/commands/${encodeURIComponent(command)}`).then((shape) => { if (alive) setRead({ of: command, ids: commandFields(shape.output).map((field) => field.id) }); }).catch(() => { if (alive) setRead({ of: command, ids: [] }); });
    return () => { alive = false; };
  }, [command]);
  return read?.of === command ? read.ids : [];
}

function useRuleValues(t: Dict, state: State, event: string) {
  const extra: ValueSection[] = [
    { id: 'event', title: t.rules.fromEvent, items: eventFields(event).map((field) => ({ label: t.rules.eventFields[field] ?? field, place: eventPlace(field), note: eventPlace(field) })) },
    { id: 'has', title: t.rules.routeHas, items: state.step_types.map((type) => ({ label: kindText(t, type.id).label, place: hasPlace(type.id), note: hasPlace(type.id) })) },
  ];
  const evidence = (state.evidence_kinds ?? []).filter((kind) => !kind.off).map((kind) => ({ id: kind.key, label: t.task.evidenceKinds[kind.key] ?? (kind.name || kind.key) }));
  return { inputs: [], props: [], evidence, extra: extra.filter((section) => section.items.length) };
}

const paramLabel = (t: Dict, command: string, id: string): string => { const kind = kindOfParam(command, id); return (kind && t.flow.params.kinds[kind]) || (t.flow.params.names[id] ?? id); };
export const eventLabel = (t: Dict, event: string): string => t.rules.events[event] ?? event;
export const checksLine = (checks: Check[]): string => checks.map((check) => `${check.left} ${check.operator} ${check.right}`.trim()).join('; ');
export const ruleLine = (t: Dict, rule: Pick<RuleShown, 'event' | 'checks' | 'command'>): string => t.rules.line(eventLabel(t, rule.event), rule.checks.length, rule.command);

interface FormProps { owner: RuleOwner; state: State; from: Draft; offered: Offered[]; locked?: boolean; report?: ReportRow | undefined; days?: number; notify: (m: string) => void; onDone: () => void }
export function RuleForm({ owner, state, from, offered, locked, report, days, notify, onDone }: FormProps) {
  const t = useT();
  const [d, setD] = useState<Draft>(from);
  const set = (fields: Partial<Draft>) => setD((now) => ({ ...now, ...fields }));
  const fields = useInputFields(d.command);
  const picked = offered.find((one) => one.name === d.command);
  const fail = (e: Error) => notify(e.message);
  const save = () => api('/commands/rule.save', 'POST', { ...owner, ...d, checks: checksOf(d.checks), input: Object.fromEntries(Object.entries(d.input).filter(([key, value]) => fields.includes(key) && value.trim())) }).then(() => { notify(t.rules.saved(d.name)); onDone(); }).catch(fail);
  const remove = async () => { if (from.id && await ask(t.rules.removeConfirm(from.name), t.rules.remove)) api('/commands/rule.remove', 'POST', { id: from.id }).then(onDone).catch(fail); };
  const dirty = JSON.stringify(d) !== JSON.stringify(from);
  const options = offered.map((one) => ({ value: one.name, label: one.name }));
  return (
    <TaskFieldsProvider value={useRuleValues(t, state, d.event)}>
      <FormCard
        name={d.name} onName={(name) => set({ name })} stored={!!from.id} removeLabel={t.rules.remove} onRemove={() => { void remove(); }} onCancel={onDone}
        canSave={!locked && dirty && !!d.name.trim() && !!picked} onSave={() => { void save(); }}
        beside={<Selector label={t.rules.when} value={d.event} onChange={(event) => set({ event: event ?? d.event })} options={TASK_EVENT_NAMES.map((one) => ({ value: one, label: eventLabel(t, one) }))} />}
      >
        <Text type="supporting" color="secondary">{t.rules.eventAbout[d.event] ?? ''}</Text>
        <ConditionChecks label={t.rules.conditions} hint={t.rules.conditionsHint} value={d.checks} onChange={(checks) => set({ checks })} />
        <div className="grid2">
          <Selector label={t.rules.combine} value={d.combine} onChange={(combine) => set({ combine: combine === 'any' ? 'any' : 'all' })} options={COMBINES.map((one) => ({ value: one, label: t.rules.combines[one] }))} />
          <Selector label={t.rules.run} value={d.command || undefined} placeholder={t.rules.pickCommand} hasSearch searchPlaceholder={t.steps.searchList} emptySearchText={t.steps.listEmpty} options={options} onChange={(command) => set({ command: command ?? '', decides: offered.find((one) => one.name === command)?.decides === true && d.decides })} />
        </div>
        {picked && <Text type="supporting" color="secondary">{picked.description}</Text>}
        {fields.map((id) => (
          <ParamField key={id} label={paramLabel(t, d.command, id)} value={d.input[id] ?? ''} onChange={(value) => set({ input: { ...d.input, [id]: value } })}
            fixed={({ value, onChange }) => <TextInput label={id} isLabelHidden value={value} onChange={onChange} />} />
        ))}
        {picked?.decides && <Switch label={t.rules.decides} description={t.rules.decidesHint} value={d.decides} onChange={(decides) => set({ decides })} />}
        <div className="row rule-state">
          <Switch label={t.rules.on} value={!d.off} onChange={(on) => set({ off: !on })} />
          <TextInput label={t.rules.position} value={String(d.position)} onChange={(value) => { const at = Number(value); if (Number.isInteger(at) && at >= 0) set({ position: at }); }} />
        </div>
        {report && days !== undefined && <Text type="supporting" color="secondary" hasTabularNumbers>{t.rules.report(days, report.took, report.people, report.would, report.undone)}</Text>}
      </FormCard>
    </TaskFieldsProvider>
  );
}

interface RowProps { rule: RuleShown; owner: RuleOwner; state: State; offered: Offered[]; report: ReportRow | undefined; days: number | undefined; notify: (m: string) => void; onDone: () => void }
function RuleRow({ rule, owner, state, offered, report, days, notify, onDone }: RowProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const turn = (on: boolean) => api('/commands/rule.save', 'POST', { ...owner, ...draftOf(rule), checks: rule.checks, off: !on }).then(onDone).catch((e: Error) => notify(e.message));
  if (open) return <RuleForm owner={owner} state={state} offered={offered} from={draftOf(rule)} report={report} days={days} notify={notify} onDone={() => { setOpen(false); onDone(); }} />;
  const facts = [ruleLine(t, rule), rule.turned_on_by ? t.rules.by(rule.turned_on_by) : '', report && days !== undefined && report.took + report.people > 0 ? t.rules.report(days, report.took, report.people, report.would, report.undone) : ''];
  return (
    <div className="row rule-row">
      <div className="rule-row-text">
        <Text weight="medium">{`${rule.position + 1}. ${rule.name}`}</Text>
        <Text type="supporting" color="secondary">{facts.filter(Boolean).join(' · ')}</Text>
      </div>
      <Button size="sm" variant="ghost" label={t.rules.edit} onClick={() => setOpen(true)} />
      <Switch label={t.rules.on} isLabelHidden value={!rule.off} onChange={(on) => { void turn(on); }} />
    </div>
  );
}

export function RuleSettings({ project, state, notify }: SettingsPartProps) {
  const t = useT();
  const offered = useOffered();
  const [rules, setRules] = useState<RuleShown[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const load = useCallback(() => {
    api<{ output: RuleShown[] }>('/commands/rule.list', 'POST', { project_id: project.id }).then((r) => setRules(r.output)).catch((e: Error) => notify(e.message));
    api<{ output: Report }>('/commands/rule.report', 'POST', { project_id: project.id }).then((r) => setReport(r.output)).catch(() => setReport(null));
  }, [project.id, notify]);
  useEffect(() => { load(); }, [load]);
  const owner = { project_id: project.id };
  return (
    <>
      <FormList title={t.rules.title} hint={t.rules.hint} addLabel={t.rules.add} blank={(done) => <RuleForm owner={owner} state={state} offered={offered} from={blank(t.rules.firstName, rules.length)} notify={notify} onDone={() => { done(); load(); }} />}>
        {rules.map((rule) => (
          <RuleRow key={`${rule.id}-${rule.position}-${rule.off ? 1 : 0}`} rule={rule} owner={owner} state={state} offered={offered} report={report?.rules.find((one) => one.id === rule.id)} days={report?.days} notify={notify} onDone={load} />
        ))}
      </FormList>
      <div className="rules-more">
        <RuleSets project={project} state={state} offered={offered} notify={notify} onUsed={load} />
        <RiskPlaces project={project} notify={notify} />
      </div>
    </>
  );
}

addSettingsPart({ id: 'rules', section: 'automation', component: RuleSettings });
