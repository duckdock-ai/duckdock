import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { ALONE, checksOf, OPERATORS, type Check, type Operator } from '../../../server/src/shapes/condition.shared';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { ParamField } from './ParamField';

const isOperator = (value: string): value is Operator => OPERATORS.some((one) => one === value);

interface Props { label: string; hint?: string | undefined; value: string; onChange: (value: string) => void }
export function ConditionChecks({ label, hint, value, onChange }: Props) {
  const t = useT();
  const checks = checksOf(value);
  const save = (next: Check[]) => onChange(JSON.stringify(next));
  const set = (at: number, patch: Partial<Check>) => save(checks.map((check, i) => (i === at ? { ...check, ...patch } : check)));
  return (
    <div className="condition-checks">
      <Text type="label">{label}</Text>
      {hint && <Text type="supporting" color="secondary">{hint}</Text>}
      {checks.map((check, at) => (
        <div key={at} className="condition-check">
          <ParamField label={t.condition.left} value={check.left} onChange={(left) => set(at, { left })}
            fixed={({ value: shown, onChange }) => <TextInput label={t.condition.left} isLabelHidden value={shown} onChange={onChange} />} />
          <div className="condition-check-row">
            <Selector label={t.condition.operator} options={OPERATORS.map((one) => ({ value: one, label: t.condition.operators[one] }))} value={check.operator} onChange={(next) => { if (next && isOperator(next)) set(at, { operator: next }); }} />
            <button type="button" className="icon-btn tip" aria-label={t.condition.remove} onClick={() => save(checks.filter((_, i) => i !== at))}><NavIcon name="trash" /></button>
          </div>
          {!ALONE.includes(check.operator) && (
            <ParamField label={t.condition.right} value={check.right} onChange={(right) => set(at, { right })}
              fixed={({ value: shown, onChange }) => <TextInput label={t.condition.right} isLabelHidden value={shown} onChange={onChange} />} />
          )}
        </div>
      ))}
      <div className="row"><Button size="sm" label={t.condition.add} onClick={() => save([...checks, { left: '', operator: 'equals', right: '' }])} /></div>
    </div>
  );
}

export const checksSummary = (value: string, count: (n: number) => string) => count(checksOf(value).length);
