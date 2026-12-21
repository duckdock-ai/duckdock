import { Fragment, useState } from 'react';
import { useConfigValues } from './useConfigValues';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { api, type Connection, type Runtime } from '../platform/api';
import { useT } from '../platform/i18n';
import { accountName, ModelPickDialog, ModelValue, type Picked } from '../platform/ModelPick';
import { useModelNames } from '../platform/useModels';
import { SettingGroup, SettingRow } from '../platform/SettingRows';

type Notify = (m: string) => void;
const ROLES = {
  lead: { model: 'chat_model', connection: 'chat_connection' },
  doubt: { model: 'doubt_model', connection: 'doubt_connection' },
  terms: { model: 'knowledge_terms_model', connection: 'knowledge_terms_connection' },
} as const;
type Role = keyof typeof ROLES;
const ROLE_IDS = Object.keys(ROLES) as Role[];
const NAMES_FROM = 'claude-code';

const LEAD_RUNTIME = 'chat_runtime';
const RUNTIME_WIDTH = 220;

export function ModelRoles({ connections, runtimes, notify }: { connections: Connection[]; runtimes: Runtime[]; notify: Notify }) {
  const t = useT();
  const [values, setValues] = useConfigValues(notify);
  const [opened, setOpened] = useState<Role | null>(null);
  const names = useModelNames(NAMES_FROM);
  const emptyOf = (role: Role) => (role === 'terms' ? t.modelRoles.off : t.agents.modelDefault);
  const several = connections.length > 1;
  const save = (role: Role, picked: Picked) => {
    const patch = { [ROLES[role].connection]: picked.account, [ROLES[role].model]: picked.model };
    api('/settings', 'PATCH', patch).then(() => { setValues((before) => ({ ...before, ...patch })); setOpened(null); }).catch((e: Error) => notify(e.message));
  };
  const runOn = (runtime: string) => {
    const patch = { [LEAD_RUNTIME]: runtime };
    api('/settings', 'PATCH', patch).then(() => setValues((before) => ({ ...before, ...patch }))).catch((e: Error) => notify(e.message));
  };
  return (
    <SettingGroup mark="model_roles" title={t.modelRoles.title} hint={t.modelRoles.hint}>
      {ROLE_IDS.map((role) => {
        const model = values[ROLES[role].model] ?? '';
        return (
          <Fragment key={role}>
            <SettingRow label={t.modelRoles.roles[role].name} hint={t.modelRoles.roles[role].about}>
              <ModelValue model={model ? names[model] ?? model : emptyOf(role)} account={several ? accountName(t, connections, values[ROLES[role].connection] || null) : null} />
              <Button size="sm" variant="secondary" label={t.modelRoles.change} onClick={() => setOpened(role)} />
            </SettingRow>
            {role === 'lead' && (
              <SettingRow label={t.modelRoles.leadRuntime} hint={t.modelRoles.leadRuntimeHint}>
                <Selector label={t.modelRoles.leadRuntime} isLabelHidden width={RUNTIME_WIDTH} value={values[LEAD_RUNTIME] ?? ''} onChange={(next) => next !== null && runOn(next)}
                  options={[{ value: '', label: t.agents.followsModel }, ...runtimes.filter((one) => one.available || one.id === values[LEAD_RUNTIME]).map((one) => ({ value: one.id, label: one.available ? one.label : t.modelRoles.notInstalled(one.label) }))]} />
              </SettingRow>
            )}
          </Fragment>
        );
      })}
      {opened && (
        <ModelPickDialog
          title={t.modelRoles.roles[opened].name} subtitle={t.modelRoles.roles[opened].about} runtime={null} connections={connections} emptyModel={emptyOf(opened)}
          value={{ account: values[ROLES[opened].connection] ?? '', model: values[ROLES[opened].model] ?? '', effort: '' }}
          onClose={() => setOpened(null)} onSave={(picked) => save(opened, picked)}
        />
      )}
    </SettingGroup>
  );
}
