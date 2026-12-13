import { Selector } from '@astryxdesign/core/Selector';

export interface PickOption { value: string; label: string }
interface Props { label: string; value: string; options: PickOption[]; onChange: (value: string) => void; variant?: 'input' | 'secondary' | 'ghost'; compact?: boolean }

export function Pick({ label, value, options, onChange, variant = 'input', compact = false }: Props) {
  const picker = <Selector label={label} isLabelHidden size="sm" variant={variant} value={value} options={options} onChange={(next) => onChange(next ?? '')} />;
  return compact ? <span className="pick-compact">{picker}</span> : picker;
}
