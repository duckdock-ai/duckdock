import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { Switch } from '@astryxdesign/core/Switch';
import { api, type Project } from '../platform/api';
import { useT } from '../platform/i18n';

const TRUSTED = 'on';
const UNTRUSTED = 'off';

export function RepoSettingsTrust({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const trusted = project.repo_settings === TRUSTED;
  const change = (next: boolean) => api(`/projects/${project.id}`, 'PATCH', { repo_settings: next ? TRUSTED : UNTRUSTED })
    .then(() => notify(next ? t.repoSettings.trusted : t.repoSettings.untrusted))
    .catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.repoSettings.title}>
      <SettingRow label={t.repoSettings.toggle} hint={trusted ? t.repoSettings.onHint : t.repoSettings.offHint}><Switch label={t.repoSettings.toggle} isLabelHidden value={trusted} onChange={(next) => { void change(next); }} /></SettingRow>
    </SettingGroup>
  );
}
