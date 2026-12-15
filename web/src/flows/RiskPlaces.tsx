import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Project } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { SettingGroup } from '../platform/SettingRows';

interface RiskPlace { pattern: string; level: string; why: string }
const text = (fields: Record<string, unknown>, key: string): string => { const value = fields[key]; return typeof value === 'string' ? value : ''; };

function placesOf(project: Project): RiskPlace[] {
  try {
    const raw: unknown = JSON.parse(project.risk_paths || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((one: unknown) => {
      if (!one || typeof one !== 'object') return [];
      const fields = Object.fromEntries(Object.entries(one));
      return text(fields, 'pattern') ? [{ pattern: text(fields, 'pattern'), level: text(fields, 'level'), why: text(fields, 'why') }] : [];
    });
  } catch { return []; }
}

export function RiskPlaces({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const stored = placesOf(project);
  const [places, setPlaces] = useState(stored);
  const dirty = JSON.stringify(places) !== JSON.stringify(stored);
  const set = (at: number, patch: Partial<RiskPlace>) => setPlaces(places.map((one, i) => (i === at ? { ...one, ...patch } : one)));
  const save = () => api(`/projects/${project.id}`, 'PATCH', { risk_paths: places.filter((one) => one.pattern.trim() && one.level.trim()) }).then(() => notify(t.rules.placesSaved)).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.rules.placesTitle} hint={t.rules.placesHint}>
      {places.length > 0 && <div className="set-free risk-places">
        {places.map((place, at) => (
          <div key={at} className="risk-place">
            <TextInput label={t.rules.pattern} isLabelHidden placeholder="billing/**" value={place.pattern} onChange={(pattern) => set(at, { pattern })} />
            <TextInput label={t.rules.level} isLabelHidden placeholder={t.rules.levelExample} value={place.level} onChange={(level) => set(at, { level })} />
            <TextInput label={t.rules.why} isLabelHidden placeholder={t.rules.why} value={place.why} onChange={(why) => set(at, { why })} />
            <button type="button" className="icon-btn tip" aria-label={t.rules.removePlace} onClick={() => setPlaces(places.filter((_, i) => i !== at))}><NavIcon name="trash" /></button>
          </div>
        ))}
      </div>}
      <div className="set-free row">
        <Button size="sm" label={t.rules.addPlace} onClick={() => setPlaces([...places, { pattern: '', level: t.rules.levelExample, why: '' }])} />
        <Button size="sm" variant="primary" label={t.common.save} isDisabled={!dirty} onClick={() => { void save(); }} />
      </div>
    </SettingGroup>
  );
}
