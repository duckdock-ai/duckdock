import { useCallback, useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { PARTS, type Part } from './parts';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { AccountCard, useAccounts } from './Accounts';
import { api, type ServiceConnection } from '../platform/api';
import { useT } from '../platform/i18n';
import type { PickedRepo } from './projectStart';

interface Folder { path: string; parent: string | null; repo: boolean; native: boolean; places: { name: string; path: string }[]; dirs: { name: string; path: string; repo: boolean }[] }
const FOLDER_SIGN = 'M1.5 4.5a1 1 0 0 1 1-1h3.2l1.4 1.6h6.4a1 1 0 0 1 1 1v6.4a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z';
interface Github { installed: boolean; signedIn: boolean; user: string; repos: { name: string; description: string; private: boolean; updated: string }[] }
interface Option { value: string; label: string }

export interface Archive { format: string; project: { name: string; remote: string }; memory: unknown[]; tasks: unknown[]; pipelines: unknown[]; agents: unknown[]; chat: unknown[] }
export type HostsView = (target: { path?: string; url?: string }, onConnection: (id: string | null) => void) => ReactNode;
export const GITHUB_SITE = 'https://github.com';
const count = (a: Archive, p: Part) => ({ knowledge: a.memory.length, tasks: a.tasks.length, pipelines: a.pipelines.length, chat: a.chat?.length ?? 0 })[p];

export function useFolderReach(onError: (m: string) => void) {
  const [folder, setFolder] = useState<Folder | null>(null);
  const [typed, setTyped] = useState('');
  const [filter, setFilter] = useState('');
  const read = useCallback((path?: string) => {
    api<Folder>(`/fs${path ? `?path=${encodeURIComponent(path)}` : ''}`).then((f) => { setFolder(f); setTyped(f.path); }).catch((e: Error) => onError(e.message));
  }, [onError]);
  const go = (path?: string) => { onError(''); setFilter(''); read(path); };
  useEffect(() => { read(); }, [read]);
  return { folder, typed, setTyped, go, filter, setFilter };
}

export function chooseNatively(from: string | undefined): Promise<string | null> {
  return api<{ path: string | null }>('/fs/pick', 'POST', { from }).then((r) => r.path);
}

export function FolderPanel({ reach, onUse }: { reach: ReturnType<typeof useFolderReach>; onUse: (path: string) => void }) {
  const t = useT();
  const { folder, typed, setTyped, go, filter, setFilter } = reach;
  const parts = folder ? folder.path.split('/').filter(Boolean) : [];
  const shown = (folder?.dirs ?? []).filter((d) => d.name.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <div className="np-panel">
      <form className="row folder-path" onSubmit={(e) => { e.preventDefault(); go(typed); }}>
        <TextInput label={t.project.pathLabel} isLabelHidden value={typed} onChange={setTyped} width="100%" />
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
          <div className="picker" role="listbox" aria-label={t.project.linkFolder}>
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
      {folder && (
        <div className="row">
          <Text type="supporting" color="secondary" maxLines={1}>{folder.path}</Text>
          <span className="spacer" />
          <Button size="sm" variant="primary" label={t.project.useFolder} onClick={() => onUse(folder.path)} />
        </div>
      )}
    </div>
  );
}

function useGithubCli(onError: (m: string) => void) {
  const t = useT();
  const [github, setGithub] = useState<Github | null>(null);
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
  const first = useEffectEvent(read);
  useEffect(() => { first(); }, []);
  useEffect(() => { if (signIns) onSignIn(); }, [signIns]);
  return { github, load, account, reloadAccounts };
}

function RepoList({ options, onPick }: { options: { value: string; label: string; line?: string; isPrivate?: boolean }[]; onPick: (value: string, label: string) => void }) {
  const t = useT();
  const [filter, setFilter] = useState('');
  const shown = options.filter((o) => o.label.toLowerCase().includes(filter.trim().toLowerCase()));
  return (
    <>
      <TextInput label={t.project.filterRepos} isLabelHidden placeholder={t.project.filterRepos} value={filter} onChange={setFilter} hasAutoFocus />
      <div className="picker" role="listbox" aria-label={t.project.pickRepo}>
        {shown.map((o) => (
          <button key={o.value} role="option" aria-selected={false} onClick={() => onPick(o.value, o.label)}>
            <span className="plugin-text"><Text weight="medium">{o.label}</Text>{o.line && <Text type="supporting" color="secondary" maxLines={1}>{o.line}</Text>}</span>
            {o.isPrivate && <Badge label={t.project.private} />}
          </button>
        ))}
      </div>
    </>
  );
}

function CliRepos({ onPick, onError }: { onPick: (repo: PickedRepo) => void; onError: (m: string) => void }) {
  const t = useT();
  const { github, load, account, reloadAccounts } = useGithubCli(onError);
  if (!github) return <Text color="secondary">{t.common.loading}</Text>;
  if (!github.installed) return <Text type="supporting" color="secondary">{t.project.githubNoCli}</Text>;
  if (!github.signedIn) {
    return (
      <>
        {account && <AccountCard account={account} onChange={() => { reloadAccounts(); load(); }} notify={onError} />}
        <div className="row"><Button size="sm" label={t.project.refresh} onClick={load} /></div>
      </>
    );
  }
  return (
    <>
      <Text type="supporting" color="secondary">{t.project.githubUser(github.user)}</Text>
      <RepoList options={github.repos.map((r) => ({ value: r.name, label: r.name, line: r.description, isPrivate: r.private }))} onPick={(value, label) => onPick({ clone: value, connection: null, label })} />
    </>
  );
}

function ConnectedRepos({ connection, onPick }: { connection: ServiceConnection; onPick: (repo: PickedRepo) => void }) {
  const t = useT();
  const [options, setOptions] = useState<Option[] | null>(null);
  const [failed, setFailed] = useState('');
  useEffect(() => {
    let alive = true;
    api<{ output: { options: Option[] } }>('/commands/service.options', 'POST', { connection: connection.id, list: 'repos' })
      .then((r) => { if (alive) setOptions(r.output.options); })
      .catch((e: Error) => { if (alive) setFailed(e.message); });
    return () => { alive = false; };
  }, [connection.id]);
  return (
    <>
      <Text type="supporting" color="secondary">{t.hosts.githubConnected(connection.account || connection.name)}</Text>
      {failed && <Text className="form-error" wordBreak="break-word">{failed}</Text>}
      {!options && !failed && <Text color="secondary">{t.hosts.githubLoading}</Text>}
      {options && <RepoList options={options} onPick={(value, label) => onPick({ clone: value, connection: connection.id, label })} />}
    </>
  );
}

function AddressLine({ onPick }: { onPick: (repo: PickedRepo) => void }) {
  const t = useT();
  const [url, setUrl] = useState('');
  const use = () => { if (url.trim()) onPick({ clone: url.trim(), connection: null, label: url.trim() }); };
  return (
    <form className="np-address" onSubmit={(e) => { e.preventDefault(); use(); }}>
      <TextInput label={t.project.urlLabel} isLabelHidden value={url} onChange={setUrl} placeholder={t.project.urlPlaceholder} />
      <Button label={t.project.useAddress} isDisabled={!url.trim()} onClick={use} />
    </form>
  );
}

export function GithubPanel({ connections, hosts, onPick, onError }: { connections: ServiceConnection[]; hosts: HostsView; onPick: (repo: PickedRepo) => void; onError: (m: string) => void }) {
  const t = useT();
  const github = connections.find((c) => c.service === 'github' && c.ok);
  return (
    <div className="np-panel">
      {github ? <ConnectedRepos connection={github} onPick={onPick} /> : (
        <>
          {hosts({ url: GITHUB_SITE }, () => undefined)}
          <Text type="label">{t.hosts.orCli}</Text>
          <CliRepos onPick={onPick} onError={onError} />
        </>
      )}
      <Text type="label">{t.project.orAddress}</Text>
      <AddressLine onPick={onPick} />
      <Text type="supporting" color="secondary">{t.project.cloneNote}</Text>
    </div>
  );
}

export function ArchivePick({ archive, take, onTake }: { archive: Archive; take: Part[]; onTake: (parts: Part[]) => void }) {
  const t = useT();
  return (
    <div className="archive-pick">
      <Text type="supporting" color="secondary">
        {t.project.archiveSummary(archive.project.name, archive.memory.length, archive.tasks.length, archive.pipelines.length, archive.agents.length)}
        {archive.project.remote ? ` ${t.project.archiveRemote(archive.project.remote)}` : ''}
      </Text>
      <div className="row wrap">
        <Text type="supporting" color="secondary">{t.project.archiveTake}</Text>
        {PARTS.filter((p) => count(archive, p) > 0).map((p) => (
          <label key={p} className="graph-check"><input type="checkbox" checked={take.includes(p)} onChange={(e) => onTake(e.target.checked ? [...take, p] : take.filter((x) => x !== p))} /> <span>{t.settings.parts[p]} · {count(archive, p)}</span></label>
        ))}
      </div>
    </div>
  );
}
