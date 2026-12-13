import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { shownNameKey } from '../../../server/src/platform/names.shared';
import type { Stage, State } from '../platform/api';

const FLOWS = 'flows';
const idsOf = (value: string) => value.split(',').map((one) => one.trim()).filter(Boolean);
type Settings = Pick<Stage, 'settings'>;
interface Props { label: string; hint?: string | undefined; data: Settings; set: (f: Partial<Settings>) => void; state: State; current: string }

export function BranchFlows({ label, hint, data, set, state, current }: Props) {
  const chosen = idsOf(data.settings?.[FLOWS] ?? '');
  const flip = (id: string, on: boolean) => {
    const ids = on ? [...chosen, id] : chosen.filter((one) => one !== id);
    const names = ids.map((one) => state.pipelines.find((p) => p.id === one)?.name ?? one);
    set({ settings: { ...data.settings, [FLOWS]: ids.join(','), [shownNameKey(FLOWS)]: names.join(' · ') } });
  };
  return (
    <div className="switch-cases">
      <Text type="label">{label}</Text>
      {hint && <Text type="supporting" color="secondary">{hint}</Text>}
      {state.pipelines.filter((p) => p.id !== current).map((p) => <Switch key={p.id} label={p.name} value={chosen.includes(p.id)} onChange={(on) => flip(p.id, on)} />)}
    </div>
  );
}

export const branchFlowsSummary = (value: string, state: State) => idsOf(value).map((id) => state.pipelines.find((p) => p.id === id)?.name ?? id).join(' · ');
