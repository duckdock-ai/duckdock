import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { api, command, type Connection } from '../platform/api';
import { useT } from '../platform/i18n';
import { accountName, ModelPickDialog, ModelValue, type Picked } from '../platform/ModelPick';
import { useModelNames } from '../platform/useModels';
import { SettingGroup, SettingRow } from '../platform/SettingRows';

type Notify = (m: string) => void;
interface Stored { key: string; value: string }
const ROLES = {
  lead: { model: 'chat_model', connection: 'chat_connection' },
  doubt: { model: 'doubt_model', connection: 'doubt_connection' },
  terms: { model: 'knowledge_terms_model', connection: 'knowledge_terms_connection' },
} as const;
type Role = keyof typeof ROLES;
const ROLE_IDS = Object.keys(ROLES) as Role[];
const RUNTIME = 'claude-code';

export function ModelRoles({ connections, notify }: { connections: Connection[]; notify: Notify }) {
  const t = useT();
  const [values, setValues] = useState<Record<string, string>>({});
  const [opened, setOpened] = useState<Role | null>(null);
  const names = useModelNames(RUNTIME);
  useEffect(() => { command<Stored[]>('config.get').then((all) => setValues(Object.fromEntries(all.map((one) => [one.key, one.value])))).catch((e: Error) => notify(e.message)); }, [notify]);
  const emptyOf = (role: Role) => (role === 'terms' ? t.modelRoles.off : t.agents.modelDefault);
  const several = connections.filter((c) => c.runtime === RUNTIME).length > 1;
  const save = (role: Role, picked: Picked) => {
    const patch = { [ROLES[role].connection]: picked.account, [ROLES[role].model]: picked.model };
    api('/settings', 'PATCH', patch).then(() => { setValues((before) => ({ ...before, ...patch })); setOpened(null); }).catch((e: Error) => notify(e.message));
  };
  return (
    <SettingGroup mark="model_roles" title={t.modelRoles.title} hint={t.modelRoles.hint}>
      {ROLE_IDS.map((role) => {
        const model = values[ROLES[role].model] ?? '';
        return (
          <SettingRow key={role} label={t.modelRoles.roles[role].name} hint={t.modelRoles.roles[role].about}>
            <ModelValue model={model ? names[model] ?? model : emptyOf(role)} account={several ? accountName(t, connections, values[ROLES[role].connection] || null) : null} />
            <Button size="sm" variant="secondary" label={t.modelRoles.change} onClick={() => setOpened(role)} />
          </SettingRow>
        );
      })}
      {opened && (
        <ModelPickDialog
          title={t.modelRoles.roles[opened].name} subtitle={t.modelRoles.roles[opened].about} runtime={RUNTIME} connections={connections} emptyModel={emptyOf(opened)}
          value={{ account: values[ROLES[opened].connection] ?? '', model: values[ROLES[opened].model] ?? '', effort: '' }}
          onClose={() => setOpened(null)} onSave={(picked) => save(opened, picked)}
        />
      )}
    </SettingGroup>
  );
}
