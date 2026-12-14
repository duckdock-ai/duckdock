import { useBusy } from '../platform/useBusy';
import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type PluginShown } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';

type Notify = (m: string) => void;
interface Property { type?: string; description?: string; enum?: unknown[]; secret?: boolean; default?: unknown }
interface SettingsView { schema: { properties?: Record<string, Property>; required?: string[] }; values: Record<string, unknown>; secrets: Record<string, boolean> }
const FORM_WIDTH = 520;
const NUMBERS = ['number', 'integer'];

export const addsOf = (t: Dict, p: PluginShown) => [
  p.steps.length ? t.plugins.adds.steps(p.steps.length) : '',
  p.services.length ? t.plugins.adds.services(p.services.length) : '',
  p.performs.length ? t.plugins.adds.performs(p.performs.length) : '',
  p.tools.length ? t.plugins.adds.tools(p.tools.length) : '',
  p.commands.length ? t.plugins.adds.commands(p.commands.length) : '',
  p.hooks.length ? t.plugins.adds.hooks(p.hooks.length) : '',
  p.tasks?.length ? t.plugins.adds.tasks(p.tasks.length) : '',
  p.formats?.length ? t.plugins.adds.formats(p.formats.join(', ')) : '',
].filter(Boolean).join(' · ');

const textOf = (value: unknown) => (value === undefined || value === null ? '' : String(value));
function valueFor(property: Property, text: string): unknown {
  if (property.type && NUMBERS.includes(property.type)) return text.trim() === '' ? undefined : Number(text);
  return text;
}

interface FieldProps { name: string; property: Property; value: unknown; set: boolean; required: boolean; put: (value: unknown) => void }
function SettingField({ name, property, value, set, required, put }: FieldProps) {
  const t = useT();
  const shared = { label: name, description: property.description, isOptional: !required };
  if (property.type === 'boolean') return <CheckboxInput label={name} description={property.description} value={value === undefined ? property.default === true : value === true} onChange={(on) => put(on)} />;
  if (property.enum) return <Selector {...shared} value={textOf(value ?? property.default) || undefined} options={property.enum.map((option) => ({ value: String(option), label: String(option) }))} onChange={(v) => put(v ?? undefined)} />;
  if (property.secret) return <TextInput {...shared} type="password" description={[property.description, set ? t.plugins.secretSet : t.plugins.secretEmpty].filter(Boolean).join(' · ')} value={textOf(value)} onChange={(v) => put(v)} />;
  return <TextInput {...shared} placeholder={textOf(property.default)} value={textOf(value)} onChange={(v) => put(valueFor(property, v))} />;
}

export function SettingsDialog({ plugin, onClose, notify }: { plugin: PluginShown; onClose: () => void; notify: Notify }) {
  const t = useT();
  const [view, setView] = useState<SettingsView | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [problem, setProblem] = useState('');
  useEffect(() => {
    let alive = true;
    api<{ output: SettingsView }>('/commands/plugin.settings', 'POST', { id: plugin.id }).then((r) => { if (alive) { setView(r.output); setDraft(r.output.values); } }).catch((e: Error) => notify(e.message));
    return () => { alive = false; };
  }, [plugin.id, notify]);
  const save = () => api<{ output: SettingsView }>('/commands/plugin.configure', 'POST', { id: plugin.id, values: draft })
    .then((r) => { setView(r.output); setDraft(r.output.values); setProblem(''); notify(t.plugins.saved); onClose(); })
    .catch((e: Error) => setProblem(e.message));
  const properties = Object.entries(view?.schema.properties ?? {});
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={FORM_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.plugins.settingsOf(plugin.name)} subtitle={t.plugins.settingsHint} onOpenChange={onClose} />
      <div className="form-body">
        {!view && <Text color="secondary">{t.common.loading}</Text>}
        {properties.map(([name, property]) => (
          <SettingField key={name} name={name} property={property} value={draft[name]} set={!!view?.secrets[name]} required={!!view?.schema.required?.includes(name)} put={(value) => setDraft((all) => ({ ...all, [name]: value }))} />
        ))}
        {problem && <div className="conn-pick-failed" role="alert"><Text type="supporting">{problem}</Text></div>}
        <div className="row end"><Button label={t.common.cancel} onClick={onClose} /><Button variant="primary" label={t.common.save} isDisabled={!view} onClick={() => void save()} /></div>
      </div>
    </Dialog>
  );
}

function PluginNeeds({ plugin }: { plugin: PluginShown }) {
  const t = useT();
  if (!plugin.needs?.length) return null;
  return (
    <div className="plugin-needs">
      <Text type="supporting" color="secondary">{t.plugins.needs}</Text>
      {plugin.needs.map((need) => <Badge key={`${need.kind}:${need.id}`} variant={need.met ? 'green' : 'yellow'} label={need.kind === 'plugin' ? t.plugins.needPlugin(need.id) : t.plugins.needConnection(need.id)} />)}
    </div>
  );
}

export function PluginControls({ plugin, onToggle, onSettings }: { plugin: PluginShown; onToggle: (on: boolean) => void; onSettings: () => void }) {
  const t = useT();
  const builtIn = plugin.source === 'core';
  return (
    <>
      <div className="plugin-controls">
        {builtIn ? <Badge label={t.plugins.builtIn} /> : <Switch label={t.pluginDetail.turnedOn} value={plugin.state === 'on'} onChange={onToggle} />}
        {plugin.state === 'failed' && <Badge variant="error" label={t.plugins.failed} />}
        <span className="spacer" />
        {plugin.settings && <Button size="sm" variant="secondary" label={t.plugins.settings} onClick={onSettings} />}
      </div>
      <PluginNeeds plugin={plugin} />
      {plugin.error && <div className="model-row-note"><Text type="supporting" wordBreak="break-word">{plugin.error}</Text></div>}
      {!!plugin.log?.length && (
        <details className="plugin-log">
          <summary><Text type="supporting" color="secondary">{t.plugins.log(plugin.log.length)}</Text></summary>
          {plugin.log.slice().reverse().map((line) => <Text key={`${line.at}${line.text}`} type="supporting" color="secondary" wordBreak="break-word">{new Date(line.at).toLocaleTimeString(t.time.locale)} — {line.text}</Text>)}
        </details>
      )}
    </>
  );
}

export function DropFolder({ folder, notify }: { folder: string; notify: Notify }) {
  const t = useT();
  const copy = () => void navigator.clipboard.writeText(folder).then(() => notify(t.plugins.folderCopied));
  return (
    <div className="plugin-drop">
      <Text weight="semibold">{t.plugins.dropTitle}</Text>
      <Text type="supporting" color="secondary">{t.plugins.dropHint}</Text>
      <div className="plugin-drop-path"><code>{folder}</code><Button size="sm" variant="secondary" label={t.plugins.folderCopy} onClick={copy} /></div>
    </div>
  );
}

export function CardTitle({ name, version, about }: { name: string; version: string; about: string }) {
  return (
    <>
      <ServiceIcon name={name} />
      <span className="plugin-text">
        <Text weight="semibold">{name}{version ? <span className="plugin-version"> {version}</span> : null}</Text>
        <Text type="supporting" color="secondary" maxLines={2}>{about}</Text>
      </span>
    </>
  );
}

interface SourceProps { label: string; hint: string; placeholder: string; button: string; send: (source: string) => Promise<unknown>; notify: Notify }
export function SourceField({ label, hint, placeholder, button, send, notify }: SourceProps) {
  const [source, setSource] = useState('');
  const { busy, run } = useBusy(notify);
  return (
    <div className="plugin-install">
      <TextInput label={label} description={hint} placeholder={placeholder} value={source} onChange={setSource} />
      <Button label={button} isDisabled={!source.trim() || busy} onClick={() => run(() => send(source.trim()), () => setSource(''))} />
    </div>
  );
}

export function Install({ notify }: { notify: Notify }) {
  const t = useT();
  return <SourceField label={t.plugins.install} hint={t.plugins.installHint} placeholder={t.plugins.installPlaceholder} button={t.plugins.installDo} notify={notify} send={(source) => api('/commands/plugin.install', 'POST', { source }).then(() => notify(t.plugins.installed))} />;
}

