import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Text } from '@astryxdesign/core/Text';
import { api, type Described, type PluginShown, type Skill, type ToolServer } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { askInChat } from '../chat/trying';
import { ConnSearch, ConnSection, type RowSpec } from './ConnectionRows';
import { addsOf, DropFolder, Install, PluginControls, SettingsDialog } from './Plugins';
import { imageUrl, PluginDetail, type ImageKind } from './PluginDetail';
import { OfferDetail, ownView, relatedOffers, standardView } from './pluginViews';
import { RegistrySection } from './RegistryTools';
import { AddMarket, InstalledControls, PLUGIN_FILES, useLibrary, useUploadPlugins, type Installed, type Offered } from './StandardPlugins';
import { TOOL_PRESETS, ToolServerDialog, toolState, type ToolPreset } from './ToolServers';

type Notify = (m: string) => void;
const FILTERS = ['all', 'plugin', 'skill', 'connector'] as const;
type Filter = (typeof FILTERS)[number];
type Kind = Exclude<Filter, 'all'>;
interface Yours { kind: Kind; row: RowSpec }
type Opened =
  | { kind: 'standard'; id: string } | { kind: 'own'; id: string } | { kind: 'settings'; plugin: PluginShown }
  | { kind: 'tool'; id?: string; preset?: ToolPreset } | { kind: 'offer'; offer: Offered } | { kind: 'market' } | { kind: 'git' } | { kind: 'folder' };
interface PageProps { plugins: PluginShown[]; servers: ToolServer[]; folder?: string | undefined; projectId: string; onSkills: () => void; notify: Notify }

const CATALOG_CAP = 6;
const YOURS_CAP = 6;
const KINDS: Kind[] = ['plugin', 'connector', 'skill'];
const BUILT_IN_CAP = 3;
const DIALOG_WIDTH = 640;

const OWN_STATES: Record<PluginShown['state'], (t: Dict) => NonNullable<RowSpec['state']>> = {
  on: (t) => ({ kind: 'ok', label: t.pluginsPage.on }), off: (t) => ({ kind: 'off', label: t.pluginsPage.off }), failed: (t) => ({ kind: 'failed', label: t.settings.failed }),
};

const logoOf = (kind: ImageKind, id: string, described?: Described): string | undefined => (described?.logo ? imageUrl(kind, id, described.logo) : undefined);

const fits = (words: string[], ...texts: string[]) => words.every((word) => texts.some((text) => text.toLowerCase().includes(word)));

function useSkills(projectId: string) {
  const [skills, setSkills] = useState<Skill[]>([]);
  useEffect(() => { api<Skill[]>(`/skills${projectId ? `?project=${projectId}` : ''}`).then(setSkills).catch(() => setSkills([])); }, [projectId]);
  return skills;
}

function standardRow(t: Dict, one: Installed, projectId: string, open: (o: Opened) => void): Yours {
  const on = one.projects === 'all' || one.projects.includes(projectId);
  return { kind: 'plugin', row: { key: one.id, image: logoOf('standard', one.id, one.described), name: one.name, sub: [one.description, `${t.standard.dialects[one.dialect] ?? one.dialect} · ${one.marketplace}`].filter(Boolean).join(' · '), state: { kind: one.missing?.length ? 'unchecked' : on ? 'ok' : 'off', label: one.missing?.length ? t.pluginsPage.needsSetup : on ? t.pluginsPage.on : t.pluginsPage.off }, action: { label: t.services.manage, run: () => open({ kind: 'standard', id: one.id }) } } };
}

function ownRow(t: Dict, plugin: PluginShown, open: (o: Opened) => void): Yours {
  return { kind: 'plugin', row: { key: plugin.id, image: logoOf('duckdock', plugin.id, plugin.described), name: plugin.name, sub: [plugin.about, plugin.source === 'part' ? t.pluginsPage.shipped : t.pluginsPage.duckdock, addsOf(t, plugin)].filter(Boolean).join(' · '), state: OWN_STATES[plugin.state](t), action: { label: t.services.manage, run: () => open({ kind: 'own', id: plugin.id }) } } };
}

function skillRow(t: Dict, skill: Skill, onSkills: () => void): Yours {
  return { kind: 'skill', row: { key: `skill:${skill.name}`, name: skill.name, sub: [skill.description, t.pluginsPage.skill].filter(Boolean).join(' · '), state: { kind: skill.enabled ? 'ok' : 'off', label: skill.enabled ? t.pluginsPage.on : t.pluginsPage.off }, action: { label: t.services.manage, run: onSkills } } };
}

function toolRow(t: Dict, server: ToolServer, open: (o: Opened) => void): Yours {
  const state = toolState(server);
  return { kind: 'connector', row: { key: server.id, name: server.name, sub: server.kind === 'http' ? t.pluginsPage.remoteMcp : t.pluginsPage.localMcp, state: { kind: state, label: t.settings[state] }, ...(state === 'failed' && server.detail ? { note: server.detail } : {}), action: { label: t.services.manage, run: () => open({ kind: 'tool', id: server.id }) } } };
}

function offerRow(t: Dict, offer: Offered, open: (o: Opened) => void): RowSpec {
  return { key: `${offer.marketplace}/${offer.name}`, image: logoOf('market', `${offer.name}@${offer.marketplace}`, offer.described), name: offer.name, sub: [offer.description, offer.marketplace].filter(Boolean).join(' · '), action: { label: t.standard.look, run: () => open({ kind: 'offer', offer }) } };
}

function AddMenu({ upload, open, onSkills, canUpload }: { upload: () => void; open: (o: Opened) => void; onSkills: () => void; canUpload: boolean }) {
  const t = useT();
  const a = t.pluginsPage.add;
  return (
    <DropdownMenu
      button={{ label: a.title, variant: 'primary' }} alignment="end" menuWidth={280}
      items={[
        { label: a.upload, description: a.uploadHint, onClick: upload, isDisabled: !canUpload },
        { label: a.market, description: a.marketHint, onClick: () => open({ kind: 'market' }) },
        { label: a.mcp, description: a.mcpHint, onClick: () => open({ kind: 'tool' }) },
        { type: 'divider' },
        { label: a.skill, onClick: onSkills },
        { label: a.withAgent, description: a.withAgentHint, onClick: () => askInChat(t.pluginsPage.agentDraft) },
        { type: 'divider' },
        { label: a.git, onClick: () => open({ kind: 'git' }) },
        { label: a.folder, onClick: () => open({ kind: 'folder' }) },
      ]}
    />
  );
}

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Dialog isOpen onOpenChange={(isOpen) => !isOpen && onClose()} purpose="form" width={DIALOG_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={title} onOpenChange={onClose} />
      <div className="form-body">{children}</div>
    </Dialog>
  );
}

interface OpenedProps { opened: Opened; close: () => void; installed: Installed[]; offered: Offered[]; plugins: PluginShown[]; servers: ToolServer[]; folder?: string | undefined; projectId: string; reload: () => void; open: (o: Opened) => void; notify: Notify }
function OpenedDialog({ opened, close, installed, offered, plugins, servers, folder, projectId, reload, open, notify }: OpenedProps) {
  const t = useT();
  const toggle = (p: PluginShown, on: boolean) => { api(`/commands/${on ? 'plugin.enable' : 'plugin.disable'}`, 'POST', { id: p.id }).catch((e: Error) => notify(e.message)); };
  switch (opened.kind) {
    case 'standard': {
      const one = installed.find((p) => p.id === opened.id);
      const view = one ? standardView(t, one) : null;
      return one && view ? <PluginDetail view={view} onClose={close} related={relatedOffers(offered, view, (offer) => open({ kind: 'offer', offer }))} management={<InstalledControls plugin={one} projectId={projectId} onChange={reload} notify={notify} />} /> : null;
    }
    case 'own': {
      const one = plugins.find((p) => p.id === opened.id);
      return one ? <PluginDetail view={ownView(t, one)} onClose={close} management={<PluginControls plugin={one} onToggle={(on) => toggle(one, on)} onSettings={() => open({ kind: 'settings', plugin: one })} />} /> : null;
    }
    case 'settings': return <SettingsDialog plugin={opened.plugin} onClose={close} notify={notify} />;
    case 'tool': return <ToolServerDialog key={opened.id ?? opened.preset?.id ?? 'new'} servers={servers} opened={opened.id} preset={opened.preset} onClose={close} notify={notify} />;
    case 'offer': return <OfferDetail key={opened.offer.name + opened.offer.marketplace} offer={opened.offer} offered={offered} onPick={(offer) => open({ kind: 'offer', offer })} onClose={close} onDone={() => { close(); reload(); }} notify={notify} />;
    case 'market': return <Frame title={t.pluginsPage.add.market} onClose={close}><AddMarket onDone={() => { close(); reload(); }} notify={notify} /></Frame>;
    case 'git': return <Frame title={t.pluginsPage.add.git} onClose={close}><Install notify={notify} /></Frame>;
    case 'folder': return folder ? <Frame title={t.pluginsPage.add.folder} onClose={close}><DropFolder folder={folder} notify={notify} /></Frame> : null;
  }
}

function FilterTabs({ filter, counts, onFilter }: { filter: Filter; counts: Record<Filter, number>; onFilter: (f: Filter) => void }) {
  const t = useT();
  return (
    <div className="conn-tabs" role="tablist">
      {FILTERS.map((one) => <button key={one} type="button" role="tab" aria-selected={filter === one} className={filter === one ? 'on' : ''} onClick={() => onFilter(one)}>{t.pluginsPage.filters[one]}<i>{counts[one]}</i></button>)}
    </div>
  );
}

function Catalog({ filter, words, wanted, offered, markets, servers, open, notify }: { filter: Filter; words: string[]; wanted: string; offered: Offered[]; markets: { name: string; plugins: number }[]; servers: ToolServer[]; open: (o: Opened) => void; notify: Notify }) {
  const t = useT();
  const offers = filter === 'all' || filter === 'plugin' ? offered.filter((one) => !one.installed && one.supported && fits(words, one.name, one.description, one.category)).map((one) => offerRow(t, one, open)) : [];
  const presets = filter === 'all' || filter === 'connector' ? TOOL_PRESETS.filter((p) => !servers.some((s) => s.target === p.target) && fits(words, p.name)).map((p): RowSpec => ({ key: p.id, icon: p.icon, name: p.name, sub: t.settings.presets[p.id] ?? '', action: { label: t.models.connectShort, run: () => open({ kind: 'tool', preset: p }) } })) : [];
  return (
    <>
      <ConnSection
        title={t.pluginsPage.fromMarkets} rows={offers} cap={words.length ? undefined : CATALOG_CAP} empty={filter === 'plugin' ? t.pluginsPage.noMarkets : undefined}
        extra={markets.length ? <div className="standard-markets">{markets.map((one) => <Badge key={one.name} variant="neutral" label={t.standard.market(one.name, one.plugins)} />)}</div> : undefined}
      />
      <ConnSection title={t.services.toolsOffered} rows={presets} />
      {(filter === 'all' || filter === 'connector') && <RegistrySection wanted={wanted} known={[...servers.map((s) => s.target), ...TOOL_PRESETS.map((p) => p.target)]} notify={notify} />}
    </>
  );
}

export function PluginsPage({ plugins, servers, folder, projectId, onSkills, notify }: PageProps) {
  const t = useT();
  const { markets, offered, installed, load } = useLibrary(notify);
  const skills = useSkills(projectId);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [opened, setOpened] = useState<Opened | null>(null);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const upload = useUploadPlugins(projectId, load, notify);
  const wanted = search.trim().toLowerCase();
  const words = wanted.split(/\s+/).filter(Boolean);
  const yours: Yours[] = [
    ...installed.map((one) => standardRow(t, one, projectId, setOpened)),
    ...plugins.filter((p) => p.source !== 'core').map((p) => ownRow(t, p, setOpened)),
    ...skills.filter((s) => !s.archived).map((s) => skillRow(t, s, onSkills)),
    ...servers.map((s) => toolRow(t, s, setOpened)),
  ];
  const counts: Record<Filter, number> = { all: yours.length, plugin: 0, skill: 0, connector: 0 };
  for (const one of yours) counts[one.kind] += 1;
  const found = yours.filter((one) => (filter === 'all' || one.kind === filter) && fits(words, one.row.name, one.row.sub));
  const kinds = KINDS.filter((kind) => filter === 'all' || filter === kind);
  const builtIn = plugins.filter((p) => p.source === 'core').map((p) => ownRow(t, p, setOpened).row).map(({ state: _state, ...row }) => row);
  const onDrop = (e: DragEvent) => { if (!e.dataTransfer.types.includes('Files')) return; e.preventDefault(); setOver(false); upload.send(e.dataTransfer.files); };
  return (
    <div className={`panel-body conn-page plugins-page${over ? ' dropping' : ''}`} onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }} onDragLeave={(e) => { if (e.currentTarget === e.target) setOver(false); }} onDrop={onDrop}>
      <header className="conn-hero">
        <h1>{t.pluginsPage.title}</h1>
        <Text color="secondary">{t.pluginsPage.subtitle}</Text>
      </header>
      <div className="conn-bar">
        <FilterTabs filter={filter} counts={counts} onFilter={setFilter} />
        <div className="conn-tools">
          <ConnSearch value={search} onChange={setSearch} label={t.pluginsPage.search} />
          <AddMenu upload={() => picker.current?.click()} open={setOpened} onSkills={onSkills} canUpload={!!projectId && !upload.busy} />
          <input ref={picker} type="file" accept={PLUGIN_FILES} multiple hidden onChange={(e) => { upload.send(e.target.files); e.target.value = ''; }} />
        </div>
      </div>
      {over && <div className="plugins-drop" aria-live="polite"><Text weight="medium">{t.pluginsPage.dropHere}</Text></div>}
      {!found.length && <ConnSection title={t.pluginsPage.yours(0)} rows={[]} empty={words.length ? t.pluginsPage.noMatch : t.pluginsPage.none} />}
      {kinds.map((kind) => {
        const rows = found.filter((one) => one.kind === kind).map((one) => one.row);
        return <ConnSection key={kind} title={t.pluginsPage.yourKind[kind](rows.length)} rows={rows} cap={filter === 'all' && !words.length ? YOURS_CAP : undefined} />;
      })}
      <Catalog filter={filter} words={words} wanted={wanted} offered={offered} markets={markets} servers={servers} open={setOpened} notify={notify} />
      {filter === 'all' && !words.length && <ConnSection title={t.plugins.builtInTitle} rows={builtIn} cap={BUILT_IN_CAP} />}
      {opened && <OpenedDialog opened={opened} close={() => setOpened(null)} installed={installed} offered={offered} plugins={plugins} servers={servers} folder={folder} projectId={projectId} reload={load} open={setOpened} notify={notify} />}
    </div>
  );
}
