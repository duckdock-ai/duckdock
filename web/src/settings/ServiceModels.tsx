import { useState } from 'react';
import { useConfigValues } from './useConfigValues';
import { Text } from '@astryxdesign/core/Text';
import { command, type Connection } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { ModelPickDialog, type Picked } from '../platform/ModelPick';
import { useModelNames } from '../platform/useModels';
import { SettingGroup } from '../platform/SettingRows';
import { SERVICE_ROLE_IDS, SERVICE_ROLES, serviceKeys, type ServiceRole } from '../../../server/src/settings/serviceRoles.shared';

type Notify = (m: string) => void;
export const SERVICE_MODELS_MARK = 'service_models';

const pickedOf = (values: Record<string, string>, role: ServiceRole): Picked => ({ account: values[serviceKeys(role).connection] ?? '', model: values[serviceKeys(role).model] ?? '', effort: '' });

function shownValue(t: Dict, role: ServiceRole, picked: Picked, names: Record<string, string>, connections: Connection[]): string {
  const main = SERVICE_ROLES[role].main;
  if (!picked.model && !picked.account) return t.serviceModels.same[main];
  const model = picked.model ? names[picked.model] ?? picked.model : t.serviceModels.same[main];
  const account = connections.find((c) => c.id === picked.account)?.name;
  return account ? `${model} · ${account}` : model;
}

export function ServiceModels({ connections, notify }: { connections: Connection[]; notify: Notify }) {
  const t = useT();
  const [values, setValues] = useConfigValues(notify);
  const [opened, setOpened] = useState<ServiceRole | null>(null);
  const names = { ...useModelNames('duckdock'), ...useModelNames('claude-code') };
  const save = (role: ServiceRole, picked: Picked) => {
    const account = SERVICE_ROLES[role].account ? picked.account : '';
    command('serviceModel.set', { role, model: picked.model, connection_id: account })
      .then(() => { setValues((before) => ({ ...before, [serviceKeys(role).model]: picked.model, [serviceKeys(role).connection]: account })); setOpened(null); })
      .catch((e: Error) => notify(e.message));
  };
  return (
    <SettingGroup mark={SERVICE_MODELS_MARK} title={t.serviceModels.title} hint={t.serviceModels.hint} links>
      {SERVICE_ROLE_IDS.map((role) => (
        <button key={role} type="button" className="set-home-row" onClick={() => setOpened(role)}>
          <span className="set-home-text"><Text weight="medium" maxLines={1}>{t.serviceModels.roles[role].name}</Text><Text type="supporting" color="secondary" maxLines={2}>{t.serviceModels.roles[role].about}</Text></span>
          <span className="set-home-meta">{shownValue(t, role, pickedOf(values, role), names, connections)}</span>
          <span className="set-home-chevron"><NavIcon name="next" /></span>
        </button>
      ))}
      {opened && (
        <ModelPickDialog
          title={t.serviceModels.roles[opened].name} subtitle={t.serviceModels.roles[opened].about} runtime={SERVICE_ROLES[opened].runtime} connections={connections}
          emptyModel={t.serviceModels.same[SERVICE_ROLES[opened].main]} emptyAccount={SERVICE_ROLES[opened].account ? t.serviceModels.sameAccount[SERVICE_ROLES[opened].main] : null} accountHint={t.serviceModels.accountHint}
          value={pickedOf(values, opened)} onClose={() => setOpened(null)} onSave={(picked) => save(opened, picked)}
        />
      )}
    </SettingGroup>
  );
}
