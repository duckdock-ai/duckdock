import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { shownNameKey } from '../../../server/src/platform/names.shared';
import { ACTION_INPUT } from '../../../server/src/services/services.shared';
import type { Stage, State } from '../platform/api';
import { useT } from '../platform/i18n';
import { fieldsOf } from '../platform/SchemaForm';
import { ParamField } from './ParamField';

type Settings = Pick<Stage, 'settings'>;
interface Props { shared: { label: string; description: string | undefined; value: string }; data: Settings; set: (f: Partial<Settings>) => void; state: State; current: string }
export function CallFlowPick({ shared, data, set, state, current }: Props) {
  const t = useT();
  const flows = state.pipelines.filter((p) => p.id !== current);
  const chosen = flows.find((p) => p.id === shared.value);
  const all = fieldsOf(chosen?.start_form ?? null, t.lang);
  const fields = all.filter((field) => field.id !== data.settings?.item);
  const pick = (id: string | null | undefined) => {
    const flow = flows.find((p) => p.id === id);
    const kept = Object.fromEntries(Object.entries(data.settings ?? {}).filter(([key]) => !key.startsWith(ACTION_INPUT)));
    set({ settings: { ...kept, flow: flow?.id ?? '', [shownNameKey('flow')]: flow?.name ?? '' } });
  };
  const put = (id: string, value: string) => set({ settings: { ...data.settings, [`${ACTION_INPUT}${id}`]: value } });
  return (
    <div className="call-flow">
      <Selector label={shared.label} description={shared.description} value={shared.value || undefined} placeholder={t.call.pick} options={flows.map((p) => ({ value: p.id, label: p.name }))} onChange={pick} />
      {chosen && !all.length && <Text type="supporting" color="secondary">{t.call.noForm}</Text>}
      {fields.map((field) => {
        const value = data.settings?.[`${ACTION_INPUT}${field.id}`] ?? '';
        return (
          <ParamField key={field.id} label={field.title} hint={field.description || undefined} required={field.required} value={value} onChange={(next) => put(field.id, next)}
            fixed={({ value: shown, onChange }) => <TextInput label={field.title} isLabelHidden value={shown} onChange={onChange} />} />
        );
      })}
    </div>
  );
}

export function ItemFieldPick({ shared, data, state, onChange }: { shared: Props['shared']; data: Settings; state: State; onChange: (value: string | null | undefined) => void }) {
  const t = useT();
  const form = state.pipelines.find((p) => p.id === data.settings?.flow)?.start_form ?? null;
  const fields = fieldsOf(form, t.lang);
  return <Selector label={shared.label} description={shared.description} value={shared.value || undefined} placeholder={fields.length ? t.call.pickField : t.call.noForm} options={fields.map((field) => ({ value: field.id, label: field.title }))} onChange={onChange} />;
}
