import { useState } from 'react';
import { ConnectFrame } from './Catalog';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type ToolServer } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';

interface Form { name: string; kind: 'http' | 'stdio'; target: string; secrets: string; enabled: boolean }
export interface ToolPreset { id: keyof Dict['settings']['presets']; icon?: string; name: string; kind: Form['kind']; target: string; secrets: string }
const blank: Form = { name: '', kind: 'http', target: '', secrets: '', enabled: true };

export const TOOL_PRESETS: ToolPreset[] = [
  { id: 'context7', name: 'Context7', kind: 'http', target: 'https://mcp.context7.com/mcp', secrets: '' },
  { id: 'devtools', name: 'Chrome DevTools', kind: 'stdio', target: 'npx -y chrome-devtools-mcp@latest --headless --isolated', secrets: '' },
  { id: 'github', icon: 'github', name: 'GitHub', kind: 'http', target: 'https://api.githubcopilot.com/mcp/', secrets: 'Authorization=Bearer ' },
];
export const toolState = (s: ToolServer) => (!s.enabled ? 'off' : s.ok ? 'ok' : s.checked ? 'failed' : 'unchecked');
export const checkToolServer = (id: string) => api(`/tool-servers/${id}/check`, 'POST');

function ToolOutcome({ current }: { current: ToolServer }) {
  const t = useT();
  const state = toolState(current);
  if (state !== 'ok' && state !== 'failed') return null;
  return <div className={`model-result ${state}`}><Text weight="semibold">{t.settings[state]}</Text>{current.detail && <Text type="supporting" color="secondary" wordBreak="break-word">{state === 'ok' ? `${t.settings.tools}: ${current.detail}` : current.detail}</Text>}</div>;
}

export function ToolServerDialog({ servers, opened, preset, onClose, notify }: { servers: ToolServer[]; opened?: string; preset?: ToolPreset; onClose: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [id, setId] = useState(opened);
  const current = servers.find((s) => s.id === id);
  const [form, setForm] = useState<Form>(current ? { name: current.name, kind: current.kind, target: current.target, secrets: '', enabled: !!current.enabled } : preset ? { ...blank, name: preset.name, kind: preset.kind, target: preset.target, secrets: preset.secrets } : blank);
  const [busy, setBusy] = useState(false);
  const set = (part: Partial<Form>) => setForm((f) => ({ ...f, ...part }));
  const save = () => {
    setBusy(true);
    const saved = current ? api(`/tool-servers/${current.id}`, 'PATCH', form).then(() => current.id) : api<{ id: string }>('/tool-servers', 'POST', form).then((s) => { setId(s.id); return s.id; });
    saved.then((made) => { set({ secrets: '' }); return checkToolServer(made); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  const remove = () => { if (current) void api(`/tool-servers/${current.id}`, 'DELETE').then(onClose).catch((e: Error) => notify(e.message)); };
  return (
    <ConnectFrame name={form.name || t.settings.custom} hint={t.services.toolsHint} onClose={onClose}>
        {current && !busy && <ToolOutcome current={current} />}
        <div className="grid2">
          <TextInput label={t.settings.name} value={form.name} onChange={(v) => set({ name: v })} />
          <Selector label={t.settings.kind} value={form.kind} onChange={(v) => v && set({ kind: v as Form['kind'] })} options={[{ value: 'http', label: t.settings.kinds.http }, { value: 'stdio', label: t.settings.kinds.stdio }]} />
        </div>
        <TextInput label={form.kind === 'http' ? t.settings.url : t.settings.command} value={form.target} onChange={(v) => set({ target: v })} placeholder={form.kind === 'http' ? 'https://example.com/mcp' : 'npx -y some-mcp-server'} />
        <TextArea
          label={form.kind === 'http' ? t.settings.secretsHttp : t.settings.secretsStdio} description={t.settings.secretsDescription} isOptional rows={3}
          value={form.secrets} onChange={(v) => set({ secrets: v })} placeholder={current?.has_secrets ? t.settings.secretsKept : form.kind === 'http' ? 'Authorization=Bearer …' : 'API_KEY=…'}
        />
        <Switch label={t.settings.enabled} description={t.settings.enabledDescription} value={form.enabled} onChange={(on) => set({ enabled: on })} />
        <div className="row end">
          {current && <Button variant="ghost" label={t.models.disconnect} onClick={remove} />}
          <span className="spacer" />
          <Button variant="primary" label={t.models.connectAndTest} isLoading={busy} isDisabled={busy || !form.name.trim() || !form.target.trim()} onClick={save} />
        </div>
    </ConnectFrame>
  );
}
