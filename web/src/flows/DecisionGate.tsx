import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { api, type Project, type State } from '../platform/api';
import { useT } from '../platform/i18n';
import { ConditionChecks } from './ConditionChecks';
import { TaskFieldsProvider } from './StepValues';
import { addSettingsPart } from '../platform/settingsParts';
import { checksOf } from '../../../server/src/shapes/condition.shared';

const COMBINES = ['all', 'any'] as const;
type Combine = (typeof COMBINES)[number];
interface StoredGate { criteria: string; combine: Combine; block: boolean }

function storedGate(project: Project): StoredGate {
  try {
    const raw: unknown = JSON.parse(project.gate || '{}');
    const fields = raw && typeof raw === 'object' ? Object.fromEntries(Object.entries(raw)) : {};
    return { criteria: JSON.stringify(Array.isArray(fields.criteria) ? fields.criteria : []), combine: fields.combine === 'any' ? 'any' : 'all', block: fields.block === true };
  } catch { return { criteria: '[]', combine: 'all', block: false }; }
}

export function DecisionGateSettings({ project, state, notify }: { project: Project; state: State; notify: (m: string) => void }) {
  const t = useT();
  const stored = storedGate(project);
  const [gate, setGate] = useState(stored);
  const dirty = JSON.stringify(gate) !== JSON.stringify(stored);
  const evidence = (state.evidence_kinds ?? []).filter((kind) => !kind.off).map((kind) => ({ id: kind.key, label: t.task.evidenceKinds[kind.key] ?? (kind.name || kind.key) }));
  const save = () => api(`/projects/${project.id}`, 'PATCH', { gate: { criteria: checksOf(gate.criteria), combine: gate.combine, block: gate.block } }).then(() => notify(t.projectGate.saved)).catch((e: Error) => notify(e.message));
  return (
    <TaskFieldsProvider value={{ inputs: [], props: [], evidence }}>
      <SettingGroup title={t.projectGate.title} hint={t.projectGate.hint}>
        <div className="set-free project-gate"><ConditionChecks label={t.projectGate.criteria} value={gate.criteria} onChange={(criteria) => setGate({ ...gate, criteria })} /></div>
        <SettingRow label={t.projectGate.combine}><Selector label={t.projectGate.combine} isLabelHidden value={gate.combine} onChange={(next) => setGate({ ...gate, combine: next === 'any' ? 'any' : 'all' })} options={COMBINES.map((one) => ({ value: one, label: t.steps.choices.criteria_combine?.[one] ?? one }))} /></SettingRow>
        <SettingRow label={t.projectGate.block}><Switch label={t.projectGate.block} isLabelHidden value={gate.block} onChange={(block) => setGate({ ...gate, block })} /></SettingRow>
        <div className="set-free row end"><Button size="sm" variant="primary" label={t.common.save} isDisabled={!dirty} onClick={() => { void save(); }} /></div>
      </SettingGroup>
    </TaskFieldsProvider>
  );
}

addSettingsPart({ id: 'gate', section: 'code', component: DecisionGateSettings });
