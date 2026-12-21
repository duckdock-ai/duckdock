import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Switch } from '@astryxdesign/core/Switch';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api, type Project } from '../platform/api';
import { useT } from '../platform/i18n';

export const ISOLATION_OFF = 'off';
const ISOLATION_ON = 'on';
const HOST_ROWS = 4;
const hostsOf = (project: Project): string[] => { try { const read: unknown = JSON.parse(project.hosts || '[]'); return Array.isArray(read) ? read.filter((x): x is string => typeof x === 'string') : []; } catch { return []; } };
const hostChanges = (before: string[], after: string[]) => ({ hosts: after.filter((host) => !before.includes(host)), remove_hosts: before.filter((host) => !after.includes(host)) });
const listed = (text: string) => [...new Set(text.split(/[\s,]+/).map((x) => x.trim().toLowerCase()).filter(Boolean))];

interface Props { project: Project; systemSandbox: boolean; notify: (m: string) => void }

export function IsolationSettings({ project, systemSandbox, notify }: Props) {
  const t = useT();
  const stored = hostsOf(project).join('\n');
  const [hosts, setHosts] = useState(stored);
  const on = project.isolation !== ISOLATION_OFF;
  const unsandboxed = project.unsandboxed_reads === ISOLATION_ON;
  const send = (body: { isolation?: string; unsandboxed_reads?: string; hosts?: string[]; remove_hosts?: string[] }, done: string) => api(`/projects/${project.id}`, 'PATCH', body).then(() => notify(done)).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup title={t.isolation.title}>
      <SettingRow label={t.isolation.toggle} hint={on ? t.isolation.onHint : t.isolation.offHint}><Switch label={t.isolation.toggle} isLabelHidden value={on} onChange={(next) => { void send({ isolation: next ? 'on' : ISOLATION_OFF }, next ? t.isolation.turnedOn : t.isolation.turnedOff); }} /></SettingRow>
      {!systemSandbox && <SettingRow label={t.isolation.unsandboxed} hint={unsandboxed ? t.isolation.unsandboxedOn : t.isolation.unsandboxedOff}><Switch label={t.isolation.unsandboxed} isLabelHidden value={unsandboxed} onChange={(next) => { void send({ unsandboxed_reads: next ? ISOLATION_ON : ISOLATION_OFF }, next ? t.isolation.unsandboxedAllowed : t.isolation.unsandboxedRefused); }} /></SettingRow>}
      {on && (
        <div className="set-free set-stack">
          <TextArea label={t.isolation.hosts} description={t.isolation.hostsHint} isOptional rows={HOST_ROWS} value={hosts} onChange={(v) => setHosts(v ?? '')} placeholder={t.isolation.hostsNone} />
          <div className="row"><Button variant="secondary" size="sm" label={t.common.save} isDisabled={listed(hosts).join('\n') === listed(stored).join('\n')} onClick={() => { void send(hostChanges(listed(stored), listed(hosts)), t.isolation.hostsSaved); }} /></div>
        </div>
      )}
    </SettingGroup>
  );
}
