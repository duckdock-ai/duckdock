import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { Switch } from '@astryxdesign/core/Switch';
import { api, type Project } from '../platform/api';
import { useT } from '../platform/i18n';

export const AGENTS_START_ON = 'on';
const OFF = 'off';

export function AgentsStartSettings({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const on = project.agents_start === AGENTS_START_ON;
  const turn = (next: boolean) => api(`/projects/${project.id}`, 'PATCH', { agents_start: next ? AGENTS_START_ON : OFF }).then(() => notify(next ? t.agentsStart.turnedOn : t.agentsStart.turnedOff)).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.agentsStart.title}>
      <SettingRow label={t.agentsStart.toggle} hint={on ? t.agentsStart.onHint : t.agentsStart.offHint}><Switch label={t.agentsStart.toggle} isLabelHidden value={on} onChange={(next) => { void turn(next); }} /></SettingRow>
    </SettingGroup>
  );
}
