import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { command, type Described } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { useBusy } from '../platform/useBusy';
import { tryPlugin } from '../chat/trying';
import { SchemaForm, uploadFile } from '../platform/SchemaForm';
import { SourceField } from './Plugins';

type Notify = (m: string) => void;
interface Named { name: string; description: string }
export interface Contents { described?: Described; name: string; version: string; description: string; skills: Named[]; commands: Named[]; agents: Named[]; hooks: { event: string; command: string }[]; mcp: { name: string; kind: string; target: string }[]; bin: boolean; skipped: string[]; dialect: string; runsCode: boolean }
interface Market { name: string; source: string; owner: string; description: string; plugins: number }
export interface Offered { described?: Described; marketplace: string; name: string; description: string; version: string; category: string; installed: boolean; supported: boolean }
export interface Installed extends Partial<Contents> { installed?: number; sha?: string; id: string; name: string; marketplace: string; version: string; dialect: string; enabled: boolean; projects: 'all' | string[]; settingsSchema?: Record<string, unknown> | null; settings?: Record<string, unknown>; secretsSet?: string[]; missing?: string[]; agentsBlocked?: { pipeline: string; step: string }[] }

export function useLibrary(notify: Notify) {
  const [markets, setMarkets] = useState<Market[]>([]);
  const [offered, setOffered] = useState<Offered[]>([]);
  const [installed, setInstalled] = useState<Installed[]>([]);
  const load = useCallback(() => {
    Promise.all([command<Market[]>('marketplace.list', {}), command<Offered[]>('marketplace.plugins', {}), command<Installed[]>('standard.list', {})])
      .then(([m, o, i]) => { setMarkets(m); setOffered(o); setInstalled(i); }).catch((e: Error) => notify(e.message));
  }, [notify]);
  useEffect(load, [load]);
  return { markets, offered, installed, load };
}



const firstPart = (plugin: Installed) => plugin.skills?.[0]?.name ?? plugin.commands?.[0]?.name ?? '';

function ConfigureDialog({ plugin, schema, onClose, onDone, notify }: { plugin: Installed; schema: Record<string, unknown>; onClose: () => void; onDone: () => void; notify: Notify }) {
  const t = useT();
  const [values, setValues] = useState<Record<string, unknown>>(plugin.settings ?? {});
  const { busy, run } = useBusy(notify);
  const save = () => run(() => command('standard.configure', { id: plugin.id, values: Object.fromEntries(Object.entries(values).filter(([, value]) => value !== '')) }), onDone);
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={560} padding={4}>
      <DialogHeader title={t.standard.configureTitle(plugin.name)} subtitle={plugin.secretsSet?.length ? t.standard.secretsKept(plugin.secretsSet.join(', ')) : t.standard.configureHint} onOpenChange={onClose} />
      <div className="form-body">
        <SchemaForm schema={schema} values={values} onChange={setValues} projectId="" notify={notify} isPreview />
        <div className="row end"><Button variant="ghost" label={t.common.cancel} onClick={onClose} /><Button variant="primary" label={t.common.save} isDisabled={busy} onClick={save} /></div>
      </div>
    </Dialog>
  );
}


export function InstalledControls({ plugin, projectId, onChange, notify }: { plugin: Installed; projectId: string; onChange: () => void; notify: Notify }) {
  const t = useT();
  const everywhere = plugin.projects === 'all';
  const [configuring, setConfiguring] = useState(false);
  const here = everywhere || (projectId !== '' && plugin.projects.includes(projectId));
  const turn = (name: string, input: object) => command(name, { id: plugin.id, ...input }).then(onChange).catch((e: Error) => notify(e.message));
  return (
    <>
      <div className="plugin-controls">
        {projectId && !everywhere && <Switch label={t.standard.inProject} value={here} onChange={(on) => turn(on ? 'standard.enable' : 'standard.disable', { project_id: projectId })} />}
        <Switch label={t.standard.everywhere} value={everywhere} onChange={(on) => turn(on ? 'standard.enable' : 'standard.disable', {})} />
        <span className="spacer" />
        {firstPart(plugin) && <Button size="sm" variant="secondary" label={t.standard.tryIt} onClick={() => tryPlugin({ id: plugin.id, name: plugin.name, draft: `/${plugin.name}:${firstPart(plugin)} ` })} />}
        {plugin.settingsSchema && <Button size="sm" variant={plugin.missing?.length ? 'primary' : 'secondary'} label={t.standard.configure} onClick={() => setConfiguring(true)} />}
        <Button size="sm" variant="ghost" label={t.standard.remove} onClick={() => turn('standard.remove', {})} />
      </div>
      {!!plugin.missing?.length && <Text type="supporting" color="secondary">{t.standard.missing(plugin.missing.join(', '))}</Text>}
      {!!plugin.agentsBlocked?.length && <Text type="supporting" color="secondary">{t.standard.agentsBlocked(plugin.agentsBlocked.map((one) => t.standard.stepIn(one.pipeline, one.step)).join(', '))}</Text>}
      {configuring && plugin.settingsSchema && <ConfigureDialog plugin={plugin} schema={plugin.settingsSchema} onClose={() => setConfiguring(false)} onDone={() => { setConfiguring(false); onChange(); }} notify={notify} />}
    </>
  );
}

export function partsOf(t: Dict, contents: Partial<Contents>): { title: string; items: string[] }[] {
  return [
    { title: t.standard.skills, items: (contents.skills ?? []).map((one) => one.name) }, { title: t.standard.commands, items: (contents.commands ?? []).map((one) => `/${one.name}`) },
    { title: t.standard.agents, items: (contents.agents ?? []).map((one) => one.name) }, { title: t.standard.hooks, items: (contents.hooks ?? []).map((one) => `${one.event}: ${one.command}`) },
    { title: t.standard.mcp, items: (contents.mcp ?? []).map((one) => `${one.name} · ${one.target}`) },
  ];
}

export function notesOf(t: Dict, contents: Partial<Contents>): string[] {
  return [contents.bin ? t.standard.bin : '', contents.skipped?.length ? t.standard.skipped(contents.skipped.join(', ')) : ''].filter(Boolean);
}

export const PLUGIN_FILES = '.zip,.plugin,.skill,.md';

export function useUploadPlugins(projectId: string, onDone: () => void, notify: Notify) {
  const t = useT();
  const { busy, run } = useBusy(notify);
  const send = (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length || !projectId) return;
    run(() => Promise.all(files.map((file) => uploadFile(projectId, file).then((kept) => command<{ id: string }>('standard.upload', { project_id: projectId, file: kept.id })))), (made) => { notify(t.standard.uploaded(made.map((one) => one.id).join(', '))); onDone(); });
  };
  return { busy, send };
}

export function AddMarket({ onDone, notify }: { onDone: () => void; notify: Notify }) {
  const t = useT();
  return <SourceField label={t.standard.addMarket} hint={t.standard.addMarketHint} placeholder="anthropics/claude-plugins-official" button={t.standard.add} notify={notify} send={(source) => command<{ name: string }>('marketplace.add', { source }).then((r) => { notify(t.standard.marketAdded(r.name)); onDone(); })} />;
}
