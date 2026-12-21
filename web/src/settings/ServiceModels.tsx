import { useState } from 'react';
import { useConfigValues } from './useConfigValues';
import { Selector } from '@astryxdesign/core/Selector';
import { api, command, type Connection, type Runtime } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { ModelPickDialog, type Picked } from '../platform/ModelPick';
import { useModelNames } from '../platform/useModels';
import { SettingGroup, SettingLink, SettingRow } from '../platform/SettingRows';
import { SERVICE_OFF_WHILE_EMPTY, SERVICE_ROLE_IDS, SERVICE_ROLES, serviceKeys, type ServiceRole } from '../../../server/src/settings/serviceRoles.shared';

type Notify = (m: string) => void;
export const SERVICE_MODELS_MARK = 'service_models';
const LEAD = 'lead';
const LEAD_MODEL = 'chat_model';
const LEAD_CONNECTION = 'chat_connection';
const LEAD_RUNTIME = 'chat_runtime';
const RUNTIME_WIDTH = 220;
type Opened = ServiceRole | typeof LEAD;

const pickedOf = (values: Record<string, string>, role: ServiceRole): Picked => ({ account: values[serviceKeys(role).connection] ?? '', model: values[serviceKeys(role).model] ?? '', effort: '' });
const leadPicked = (values: Record<string, string>): Picked => ({ account: values[LEAD_CONNECTION] ?? '', model: values[LEAD_MODEL] ?? '', effort: '' });

function shownValue(t: Dict, role: ServiceRole, picked: Picked, names: Record<string, string>, connections: Connection[]): string {
  if (!picked.model && !picked.account) return SERVICE_OFF_WHILE_EMPTY.includes(role) ? t.serviceModels.off : t.serviceModels.same[SERVICE_ROLES[role].main];
  const model = picked.model ? names[picked.model] ?? picked.model : t.serviceModels.same[SERVICE_ROLES[role].main];
  const account = connections.find((c) => c.id === picked.account)?.name;
  return account ? `${model} · ${account}` : model;
}

function leadValue(t: Dict, picked: Picked, names: Record<string, string>, connections: Connection[]): string {
  const model = picked.model ? names[picked.model] ?? picked.model : t.agents.modelDefault;
  const account = connections.length > 1 ? connections.find((c) => c.id === picked.account)?.name : undefined;
  return account ? `${model} · ${account}` : model;
}

export function ServiceModels({ connections, runtimes, notify }: { connections: Connection[]; runtimes: Runtime[]; notify: Notify }) {
  const t = useT();
  const [values, setValues] = useConfigValues(notify);
  const [opened, setOpened] = useState<Opened | null>(null);
  const names = { ...useModelNames('duckdock'), ...useModelNames('claude-code') };
  const save = (role: ServiceRole, picked: Picked) => {
    const account = SERVICE_ROLES[role].account ? picked.account : '';
    command('serviceModel.set', { role, model: picked.model, connection_id: account })
      .then(() => { setValues((before) => ({ ...before, [serviceKeys(role).model]: picked.model, [serviceKeys(role).connection]: account })); setOpened(null); })
      .catch((e: Error) => notify(e.message));
  };
  const saveLead = (picked: Picked) => {
    const patch = { [LEAD_CONNECTION]: picked.account, [LEAD_MODEL]: picked.model };
    api('/settings', 'PATCH', patch).then(() => { setValues((before) => ({ ...before, ...patch })); setOpened(null); }).catch((e: Error) => notify(e.message));
  };
  const runOn = (runtime: string) => {
    const patch = { [LEAD_RUNTIME]: runtime };
    api('/settings', 'PATCH', patch).then(() => setValues((before) => ({ ...before, ...patch }))).catch((e: Error) => notify(e.message));
  };
  const role = opened && opened !== LEAD ? opened : null;
  return (
    <SettingGroup mark={SERVICE_MODELS_MARK} title={t.serviceModels.title} hint={t.serviceModels.hint} links>
      <SettingLink label={t.modelRoles.roles.lead.name} hint={t.modelRoles.roles.lead.about} value={leadValue(t, leadPicked(values), names, connections)} onOpen={() => setOpened(LEAD)} />
      <SettingRow label={t.modelRoles.leadRuntime} hint={t.modelRoles.leadRuntimeHint}>
        <Selector label={t.modelRoles.leadRuntime} isLabelHidden width={RUNTIME_WIDTH} value={values[LEAD_RUNTIME] ?? ''} onChange={(next) => next !== null && runOn(next)}
          options={[{ value: '', label: t.agents.followsModel }, ...runtimes.filter((one) => one.available || one.id === values[LEAD_RUNTIME]).map((one) => ({ value: one.id, label: one.available ? one.label : t.modelRoles.notInstalled(one.label) }))]} />
      </SettingRow>
      {SERVICE_ROLE_IDS.map((id) => <SettingLink key={id} label={t.serviceModels.roles[id].name} hint={t.serviceModels.roles[id].about} value={shownValue(t, id, pickedOf(values, id), names, connections)} onOpen={() => setOpened(id)} />)}
      {opened === LEAD && (
        <ModelPickDialog
          title={t.modelRoles.roles.lead.name} subtitle={t.modelRoles.roles.lead.about} runtime={null} connections={connections} emptyModel={t.agents.modelDefault}
          value={leadPicked(values)} onClose={() => setOpened(null)} onSave={saveLead}
        />
      )}
      {role && (
        <ModelPickDialog
          title={t.serviceModels.roles[role].name} subtitle={t.serviceModels.roles[role].about} runtime={SERVICE_ROLES[role].runtime} connections={connections}
          emptyModel={SERVICE_OFF_WHILE_EMPTY.includes(role) ? t.serviceModels.off : t.serviceModels.same[SERVICE_ROLES[role].main]} emptyAccount={SERVICE_ROLES[role].account ? t.serviceModels.sameAccount[SERVICE_ROLES[role].main] : null} accountHint={t.serviceModels.accountHint}
          value={pickedOf(values, role)} onClose={() => setOpened(null)} onSave={(picked) => save(role, picked)}
        />
      )}
    </SettingGroup>
  );
}
