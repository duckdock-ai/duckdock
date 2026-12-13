import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { casesOf, checksOf, type SwitchCase } from '../../../server/src/shapes/condition.shared';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { ConditionChecks } from './ConditionChecks';

interface Draft { name: string; checks: SwitchCase['checks'] }
function draftsOf(value: string): Draft[] {
  let raw: unknown;
  try { raw = JSON.parse(value || '[]'); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  return raw.map((one: unknown) => {
    const fields = typeof one === 'object' && one !== null ? Object.fromEntries(Object.entries(one)) : {};
    return { name: typeof fields.name === 'string' ? fields.name : '', checks: checksOf(JSON.stringify(Array.isArray(fields.checks) ? fields.checks : [])) };
  });
}

export function SwitchCases({ label, hint, value, onChange }: { label: string; hint?: string | undefined; value: string; onChange: (value: string) => void }) {
  const t = useT();
  const cases = draftsOf(value);
  const save = (next: Draft[]) => onChange(JSON.stringify(next));
  const set = (at: number, patch: Partial<Draft>) => save(cases.map((one, i) => (i === at ? { ...one, ...patch } : one)));
  return (
    <div className="switch-cases">
      <Text type="label">{label}</Text>
      {hint && <Text type="supporting" color="secondary">{hint}</Text>}
      {cases.map((one, at) => (
        <div key={at} className="switch-case">
          <div className="condition-check-row">
            <TextInput label={t.switchStep.name} value={one.name} placeholder={t.switchStep.namePlaceholder} onChange={(name) => set(at, { name })} />
            <button type="button" className="icon-btn tip" aria-label={t.switchStep.remove} onClick={() => save(cases.filter((_, i) => i !== at))}><NavIcon name="trash" /></button>
          </div>
          <ConditionChecks label={t.switchStep.when} value={JSON.stringify(one.checks)} onChange={(checks) => set(at, { checks: checksOf(checks) })} />
        </div>
      ))}
      <div className="row"><Button size="sm" label={t.switchStep.add} onClick={() => save([...cases, { name: '', checks: [] }])} /></div>
      <Text type="supporting" color="secondary">{t.switchStep.otherwise}</Text>
    </div>
  );
}

export const casesSummary = (value: string, count: (n: number) => string) => count(casesOf(value).length);
