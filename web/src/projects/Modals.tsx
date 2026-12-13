import { useCallback, useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { PARTS, type Part } from './parts';
import { Badge } from '@astryxdesign/core/Badge';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Switch } from '@astryxdesign/core/Switch';
import { AccountCard, useAccounts } from './Accounts';
import { api, type ServiceConnection } from '../platform/api';
import { useT } from '../platform/i18n';

interface Folder { path: string; parent: string | null; repo: boolean; native: boolean; places: { name: string; path: string }[]; dirs: { name: string; path: string; repo: boolean }[] }
const FOLDER_SIGN = 'M1.5 4.5a1 1 0 0 1 1-1h3.2l1.4 1.6h6.4a1 1 0 0 1 1 1v6.4a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z';
interface Github { installed: boolean; signedIn: boolean; user: string; repos: { name: string; description: string; private: boolean; updated: string }[] }
export const SOURCES = ['folder', 'github', 'url', 'own'] as const;
export type Source = (typeof SOURCES)[number];

interface Archive { format: string; project: { name: string; remote: string }; memory: unknown[]; tasks: unknown[]; pipelines: unknown[]; agents: unknown[]; chat: unknown[] }
const count = (a: Archive, p: Part) => ({ knowledge: a.memory.length, tasks: a.tasks.length, pipelines: a.pipelines.length, chat: a.chat?.length ?? 0 })[p];

function useFolderSource(onError: (m: string) => void) {
  const [folder, setFolder] = useState<Folder | null>(null);
  const [typed, setTyped] = useState('');
  const [init, setInit] = useState(false);
  const read = useCallback((path?: string) => {
    api<Folder>(`/fs${path ? `?path=${encodeURIComponent(path)}` : ''}`).then((f) => { setFolder(f); setTyped(f.path); }).catch((e) => onError(e.message));
  }, [onError]);
  const [filter, setFilter] = useState('');
  const [picking, setPicking] = useState(false);
  const go = (path?: string) => { onError(''); setInit(false); setFilter(''); read(path); };
  const pick = () => {
    setPicking(true);
    api<{ path: string | null }>('/fs/pick', 'POST', { from: folder?.path }).then((r) => { if (r.path) go(r.path); }).catch((e) => onError(e.message)).finally(() => setPicking(false));
  };
  useEffect(() => { read(); }, [read]);
  return { folder, typed, setTyped, init, setInit, go, filter, setFilter, pick, picking };
}

function useGithubSource(onError: (m: string) => void) {
  const t = useT();
  const [github, setGithub] = useState<Github | null>(null);
  const [filter, setFilter] = useState('');
  const [repo, setRepo] = useState('');
  const read = () => { api<Github>('/github').then(setGithub).catch(() => onError(t.project.githubFailed)); };
  const load = () => { setGithub(null); read(); };
  const [accountList, reloadAccounts] = useAccounts();
  const account = accountList?.find((a) => a.provider === 'github');
  const signedIn = account?.signedIn;
  const [seen, setSeen] = useState(signedIn);
  const [signIns, setSignIns] = useState(0);
  if (seen !== signedIn) {
    setSeen(signedIn);
    if (signedIn && github && !github.signedIn) { setGithub(null); setSignIns(signIns + 1); }
  }
  const onSignIn = useEffectEvent(read);
  useEffect(() => { if (signIns) onSignIn(); }, [signIns]);
  return { github, filter, setFilter, repo, setRepo, load, account, reloadAccounts };
}

function FolderTab({ source }: { source: ReturnType<typeof useFolderSource> }) {
  const t = useT();
  const { folder, typed, setTyped, init, setInit, go, filter, setFilter, pick, picking } = source;
  const parts = folder ? folder.path.split('/').filter(Boolean) : [];
  const shown = (folder?.dirs ?? []).filter((d) => d.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      <form className="row folder-path" onSubmit={(e) => { e.preventDefault(); go(typed); }}>
        <TextInput label={t.project.pathLabel} isLabelHidden value={typed} onChange={setTyped} width="100%" />
        {folder?.native && <Button label={picking ? t.project.pickingNative : t.project.pickNative} isDisabled={picking} onClick={pick} />}
      </form>
      {folder && (
        <nav className="crumbs" aria-label={t.project.pathLabel}>
          <button type="button" onClick={() => go('/')}>/</button>
          {parts.map((part, n) => <button key={`${n}${part}`} type="button" aria-current={n === parts.length - 1 ? 'page' : undefined} onClick={() => go(`/${parts.slice(0, n + 1).join('/')}`)}>{part}</button>)}
        </nav>
      )}
      <div className="folder-pick">
        <div className="folder-places">
          {folder?.places.map((p) => <button key={p.path} type="button" className={folder.path === p.path ? 'active' : ''} onClick={() => go(p.path)}>{p.name}</button>)}
        </div>
        <div className="folder-list">
          <input className="tree-search" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t.project.filterFolders} aria-label={t.project.filterFolders} />
          <div className="picker" role="listbox" aria-label={t.project.tabFolder}>
            {folder?.parent && !filter && <button role="option" aria-selected={false} onClick={() => folder.parent && go(folder.parent)}><Text color="secondary">..</Text></button>}
            {folder && !shown.length && <Text type="supporting" color="secondary">{t.project.emptyFolder}</Text>}
            {shown.map((d) => (
              <button key={d.path} role="option" aria-selected={false} onClick={() => go(d.path)}>
                <span className="folder-name"><svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d={FOLDER_SIGN} fill={d.repo ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.2" /></svg><Text weight={d.repo ? 'semibold' : undefined}>{d.name}</Text></span>
                {d.repo && <Badge variant="info" label={t.project.repoBadge} />}
              </button>
            ))}
          </div>
        </div>
      </div>
      {folder && (folder.repo
        ? <Text type="supporting">{t.project.chosen(folder.path)}</Text>
        : (
          <div className="plain-folder">
            <Text weight="medium">{t.project.plainTitle}</Text>
            <Text type="supporting" color="secondary">{t.project.plainText}</Text>
            <Switch label={t.project.initHere} description={t.project.initDescription} value={init} onChange={setInit} />
          </div>
        ))}
    </>
  );
}

function GithubTab({ source, error, onError }: { source: ReturnType<typeof useGithubSource>; error: string; onError: (m: string) => void }) {
  const t = useT();
  const { github, filter, setFilter, repo, setRepo, load, account, reloadAccounts } = source;
  const repos = (github?.repos ?? []).filter((r) => r.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      {!github && !error && <Text color="secondary">{t.common.loading}</Text>}
      {github && !github.installed && <Text color="secondary">{t.project.githubNoCli}</Text>}
      {github?.installed && !github.signedIn && account && <AccountCard account={account} onChange={() => { reloadAccounts(); load(); }} notify={onError} />}
      {github?.signedIn && (
        <>
          <div className="row">
            <Text type="supporting" color="secondary">{t.project.githubUser(github.user)}</Text>
            <span className="spacer" />
          </div>
          <TextInput label={t.project.filterRepos} isLabelHidden placeholder={t.project.filterRepos} value={filter} onChange={setFilter} />
          <div className="picker" role="listbox" aria-label={t.project.tabGithub}>
            {repos.map((r) => (
              <button key={r.name} role="option" aria-selected={r.name === repo} className={r.name === repo ? 'active' : ''} onClick={() => setRepo(r.name)}>
                <span className="plugin-text"><Text weight="medium">{r.name}</Text>{r.description && <Text type="supporting" color="secondary" maxLines={1}>{r.description}</Text>}</span>
                {r.private && <Badge label={t.project.private} />}
              </button>
            ))}
          </div>
          <Text type="supporting" color="secondary">{t.project.cloneNote}</Text>
        </>
      )}
      {github && !github.signedIn && <div className="row"><Button size="sm" label={t.project.refresh} onClick={load} /></div>}
    </>
  );
}

function ArchivePick({ archive, take, onFile, onTake }: { archive: Archive | null; take: Part[]; onFile: (file: File | undefined) => void; onTake: (parts: Part[]) => void }) {
  const t = useT();
  return (
    <div className="archive-pick">
      <label>
        <Text type="label">{t.project.archive}</Text>
        <Text type="supporting" color="secondary">{t.project.archiveHint}</Text>
        <input type="file" accept=".json,application/json" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      {archive && (
        <Text type="supporting" color="secondary">
          {t.project.archiveSummary(archive.project.name, archive.memory.length, archive.tasks.length, archive.pipelines.length, archive.agents.length)}
          {archive.project.remote ? ` ${t.project.archiveRemote(archive.project.remote)}` : ''}
        </Text>
      )}
      {archive && (
        <div className="row wrap">
          <Text type="supporting" color="secondary">{t.project.archiveTake}</Text>
          {PARTS.filter((p) => count(archive, p) > 0).map((p) => (
            <label key={p} className="graph-check"><input type="checkbox" checked={take.includes(p)} onChange={(e) => onTake(e.target.checked ? [...take, p] : take.filter((x) => x !== p))} /> <span>{t.settings.parts[p]} · {count(archive, p)}</span></label>
          ))}
        </div>
      )}
    </div>
  );
}

interface Option { value: string; label: string }
export type HostsView = (target: { path?: string; url?: string }, onConnection: (id: string | null) => void) => ReactNode;
const GITHUB_SITE = 'https://github.com';

function ConnectedRepos({ connection, repo, onRepo }: { connection: ServiceConnection; repo: string; onRepo: (repo: string) => void }) {
  const t = useT();
  const [options, setOptions] = useState<Option[] | null>(null);
  const [failed, setFailed] = useState('');
  const [filter, setFilter] = useState('');
  useEffect(() => {
    let alive = true;
    api<{ output: { options: Option[] } }>('/commands/service.options', 'POST', { connection: connection.id, list: 'repos' })
      .then((r) => { if (alive) setOptions(r.output.options); })
      .catch((e: Error) => { if (alive) setFailed(e.message); });
    return () => { alive = false; };
  }, [connection.id]);
  const shown = (options ?? []).filter((o) => o.label.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      <Text type="supporting" color="secondary">{t.hosts.githubConnected(connection.account || connection.name)}</Text>
      {failed && <Text className="form-error" wordBreak="break-word">{failed}</Text>}
      {!options && !failed && <Text color="secondary">{t.hosts.githubLoading}</Text>}
      {options && <TextInput label={t.project.filterRepos} isLabelHidden placeholder={t.project.filterRepos} value={filter} onChange={setFilter} />}
      {options && (
        <div className="picker" role="listbox" aria-label={t.project.tabGithub}>
          {shown.map((o) => <button key={o.value} role="option" aria-selected={o.value === repo} className={o.value === repo ? 'active' : ''} onClick={() => onRepo(o.value)}><Text weight="medium">{o.label}</Text></button>)}
        </div>
      )}
    </>
  );
}

function GithubSource({ github, hub, hosts, onSigned, error, onError }: { github: ServiceConnection | undefined; hub: ReturnType<typeof useGithubSource>; hosts: HostsView; onSigned: (id: string | null) => void; error: string; onError: (m: string) => void }) {
  const t = useT();
  if (github) return <ConnectedRepos connection={github} repo={hub.repo} onRepo={hub.setRepo} />;
  return (
    <>
      {hosts({ url: GITHUB_SITE }, onSigned)}
      <Text type="label">{t.hosts.orCli}</Text>
      <GithubTab source={hub} error={error} onError={onError} />
    </>
  );
}

function AddressSource({ url, onUrl, hosts, onSigned }: { url: string; onUrl: (url: string) => void; hosts: HostsView; onSigned: (id: string | null) => void }) {
  const t = useT();
  return (
    <>
      <TextInput label={t.project.urlLabel} description={t.project.urlDescription} value={url} onChange={onUrl} placeholder="https://github.com/owner/repo.git" hasAutoFocus />
      <Text type="supporting" color="secondary">{t.project.cloneNote}</Text>
      {hosts({ url: url.trim() }, onSigned)}
    </>
  );
}

function OwnSource() {
  const t = useT();
  return (
    <div className="plain-folder">
      <Text weight="medium">{t.project.ownTitle}</Text>
      <Text type="supporting" color="secondary">{t.project.ownText}</Text>
    </div>
  );
}

export function ProjectForm({ source, connections, hosts, onCreated }: { source: Source; connections: ServiceConnection[]; hosts: HostsView; onCreated: (id: string) => void }) {
  const t = useT();
  const [signedBy, setSignedBy] = useState<string | null>(null);
  const github = connections.find((c) => c.service === 'github' && c.ok);
  const [name, setName] = useState('');
  const [slots, setSlots] = useState(2);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const folders = useFolderSource(setError);
  const hub = useGithubSource(setError);
  const [url, setUrl] = useState('');
  const [archive, setArchive] = useState<Archive | null>(null);
  const [take, setTake] = useState<Part[]>([...PARTS]);
  const [shownSource, setShownSource] = useState(source);
  if (shownSource !== source) { setShownSource(source); setError(''); }
  const loadHub = useEffectEvent(() => { if (!hub.github && !github) hub.load(); });
  useEffect(() => { if (source === 'github') loadHub(); }, [source]);
  const pickArchive = async (file: File | undefined) => {
    setError('');
    if (!file) { setArchive(null); return; }
    try {
      const data = JSON.parse(await file.text()) as Archive;
      if (data.format !== 'duckdock-project') throw new Error('format');
      setArchive(data);
      if (!name.trim()) setName(data.project.name);
      if (data.project.remote && !url.trim()) setUrl(data.project.remote);
    } catch { setArchive(null); setError(t.project.archiveBad); }
  };

  const { folder, typed, init } = folders;
  const bodies = { folder: { repo_path: folder?.path ?? typed, init }, github: { clone: hub.repo, connection: github?.id }, url: { clone: url.trim(), connection: signedBy ?? undefined }, own: { own: true } };
  const body = bodies[source];
  const ready = { folder: !!folder, github: !!hub.repo, url: !!url.trim(), own: !!name.trim() }[source];
  const save = () => {
    setBusy(true); setError('');
    const made = archive
      ? api<{ project: { id: string } }>('/projects/import', 'POST', { ...body, name: name.trim(), archive, parts: take }).then((r) => r.project)
      : api<{ id: string }>('/projects', 'POST', { ...body, name: name.trim(), slots });
    made.then((p) => onCreated(p.id)).catch((e) => setError(e.message)).finally(() => setBusy(false));
  };

  return (
    <>
      {source === 'folder' && <FolderTab source={folders} />}
      {source === 'folder' && folder && hosts({ path: folder.path }, setSignedBy)}
      {source === 'github' && <GithubSource github={github} hub={hub} hosts={hosts} onSigned={setSignedBy} error={error} onError={setError} />}
      {source === 'url' && <AddressSource url={url} onUrl={setUrl} hosts={hosts} onSigned={setSignedBy} />}
      {source === 'own' && <OwnSource />}

      {source !== 'own' && <ArchivePick archive={archive} take={take} onFile={(file) => void pickArchive(file)} onTake={setTake} />}
      {error && <Text className="form-error" wordBreak="break-word">{error}</Text>}
      <div className="grid2">
        <TextInput label={t.common.name} value={name} onChange={setName} isOptional={source !== 'own'} placeholder={source === 'own' ? t.project.ownNamePlaceholder : t.project.namePlaceholder} />
        <NumberInput label={t.project.slots} description={t.project.slotsDescription} value={slots} onChange={setSlots} min={1} max={8} isIntegerOnly hasNumberSteppers />
      </div>
      <div className="row end">
        <Button variant="primary" label={busy && (source === 'github' || source === 'url') ? t.project.cloning : archive ? t.project.importCreate : t.project.create} isLoading={busy} isDisabled={!ready || busy} onClick={save} />
      </div>
    </>
  );
}

const isSource = (value: string): value is Source => SOURCES.some((one) => one === value);

export function ProjectDialog({ connections, hosts, onClose, onCreated }: { connections: ServiceConnection[]; hosts: HostsView; onClose: () => void; onCreated: (id: string) => void }) {
  const t = useT();
  const [source, setSource] = useState<Source>('folder');
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={680} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.project.title} subtitle={t.project.subtitle} onOpenChange={onClose} />
      <div className="form-body">
        <TabList value={source} onChange={(v) => { if (isSource(v)) setSource(v); }} hasDivider>
          <Tab value="folder" label={t.project.tabFolder} />
          <Tab value="github" label={t.project.tabGithub} />
          <Tab value="url" label={t.project.tabUrl} />
          <Tab value="own" label={t.project.tabOwn} />
        </TabList>
        <ProjectForm source={source} connections={connections} hosts={hosts} onCreated={(id) => { onCreated(id); onClose(); }} />
      </div>
    </Dialog>
  );
}
