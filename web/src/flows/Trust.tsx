import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Project } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { addSettingsPart, type SettingsPartProps } from '../platform/settingsParts';

type Step = 'risk' | 'block' | 'auto_accept' | 'auto_merge';
interface StepState { step: Step; on: boolean; by: string; can: boolean; days: number; stats: Record<string, number> }
interface RiskPlace { pattern: string; level: 'medium' | 'high'; why: string }
const LEVELS = ['medium', 'high'] as const;

function placesOf(project: Project): RiskPlace[] {
  try {
    const raw: unknown = JSON.parse(project.risk_paths || '[]');
    return Array.isArray(raw) ? raw.flatMap((one: unknown) => (one && typeof one === 'object' && 'pattern' in one && typeof one.pattern === 'string' ? [{ pattern: one.pattern, level: 'level' in one && one.level === 'high' ? 'high' as const : 'medium' as const, why: 'why' in one && typeof one.why === 'string' ? one.why : '' }] : [])) : [];
  } catch { return []; }
}

function statsLine(t: Dict, one: StepState): string {
  const s = one.stats;
  const words = t.trust.stats;
  if (one.step === 'risk') return words.risk(one.days, s.assessed ?? 0, s.low ?? 0, s.medium ?? 0, s.high ?? 0);
  if (one.step === 'block') return words.block(one.days, s.decided ?? 0, s.would ?? 0);
  return words.auto(one.days, s.decided ?? 0, s.would ?? 0, s.undone ?? 0, s.by_rule ?? 0);
}

function RiskPlaces({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const stored = placesOf(project);
  const [places, setPlaces] = useState(stored);
  const dirty = JSON.stringify(places) !== JSON.stringify(stored);
  const set = (at: number, patch: Partial<RiskPlace>) => setPlaces(places.map((one, i) => (i === at ? { ...one, ...patch } : one)));
  const save = () => api(`/projects/${project.id}`, 'PATCH', { risk_paths: places.filter((one) => one.pattern.trim()) }).then(() => notify(t.trust.placesSaved)).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.trust.placesTitle} hint={t.trust.placesHint}>
      <div className="set-free risk-places">
        {places.map((place, at) => (
          <div key={at} className="risk-place">
            <TextInput label={t.trust.pattern} isLabelHidden placeholder="billing/**" value={place.pattern} onChange={(pattern) => set(at, { pattern })} />
            <Selector label={t.trust.level} isLabelHidden value={place.level} onChange={(level) => set(at, { level: level === 'high' ? 'high' : 'medium' })} options={LEVELS.map((one) => ({ value: one, label: t.task.riskLevels[one] ?? one }))} />
            <TextInput label={t.trust.why} isLabelHidden placeholder={t.trust.why} value={place.why} onChange={(why) => set(at, { why })} />
            <button type="button" className="icon-btn tip" aria-label={t.trust.remove} onClick={() => setPlaces(places.filter((_, i) => i !== at))}><NavIcon name="trash" /></button>
          </div>
        ))}
        <div className="row">
          <Button size="sm" label={t.trust.add} onClick={() => setPlaces([...places, { pattern: '', level: 'high', why: '' }])} />
          <Button size="sm" variant="primary" label={t.common.save} isDisabled={!dirty} onClick={() => { void save(); }} />
        </div>
      </div>
    </SettingGroup>
  );
}

export function TrustSettings({ project, notify }: SettingsPartProps) {
  const t = useT();
  const [steps, setSteps] = useState<StepState[]>([]);
  const load = useCallback(() => api<{ output: StepState[] }>('/commands/trust.state', 'POST', { project_id: project.id }).then((r) => setSteps(r.output)).catch((e: Error) => notify(e.message)), [project.id, notify]);
  useEffect(() => { void load(); }, [load]);
  const turn = (step: Step, on: boolean) => api('/commands/trust.set', 'POST', { project_id: project.id, step, on }).then(load).catch((e: Error) => notify(e.message));
  return (
    <>
      <SettingGroup title={t.trust.title} hint={t.trust.hint}>
        {steps.map((one) => (
          <SettingRow key={one.step} label={t.trust.names[one.step]} hint={[t.trust.about[one.step], statsLine(t, one), one.on && one.by ? t.trust.by(one.by) : ''].filter(Boolean).join(' · ')}>
            <Switch label={t.trust.names[one.step]} isLabelHidden value={one.on} isDisabled={!one.on && !one.can} onChange={(on) => { void turn(one.step, on); }} />
          </SettingRow>
        ))}
      </SettingGroup>
      <RiskPlaces project={project} notify={notify} />
    </>
  );
}

addSettingsPart({ id: 'trust', section: 'automation', component: TrustSettings });
