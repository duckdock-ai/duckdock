import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { api, type Project } from '../platform/api';
import { useT } from '../platform/i18n';

const ON = 'on';
const OFF = 'off';

export function AgentsStartSettings({ project, notify }: { project: Project; notify: (m: string) => void }) {
  const t = useT();
  const on = project.agents_start === ON;
  const turn = (next: boolean) => api(`/projects/${project.id}`, 'PATCH', { agents_start: next ? ON : OFF }).then(() => notify(next ? t.agentsStart.turnedOn : t.agentsStart.turnedOff)).catch((e: Error) => notify(e.message));
  return (
    <div className="transfer">
      <Text type="label">{t.agentsStart.title}</Text>
      <Text type="supporting" color="secondary">{on ? t.agentsStart.onHint : t.agentsStart.offHint}</Text>
      <Switch label={t.agentsStart.toggle} value={on} onChange={(next) => { void turn(next); }} />
    </div>
  );
}
