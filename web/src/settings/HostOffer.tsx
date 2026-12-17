import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, serviceSpec, type ServiceConnection } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { HostSignIn, type HostService } from './HostSignIn';

export interface HostRemote { name: string; url: string; host: string; site: string; kind: string; service: string | null; connection: { id: string; name: string; account: string } | null; reach: { covered: boolean; add_page: string } | null }
export interface Hosts { git: boolean | null; folder: string; remotes: HostRemote[] }
export interface HostTarget { path?: string; url?: string }
type Notify = (m: string) => void;
type Loaded = { key: string; hosts: Hosts | null; failed: string };

const ASK_DELAY_MS = 350;
const keyOf = (target: HostTarget) => (target.path ? `path=${encodeURIComponent(target.path)}` : target.url ? `url=${encodeURIComponent(target.url)}` : '');

function useHosts(target: HostTarget, stamp: string): Loaded | null {
  const key = keyOf(target);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!key) return undefined;
    let alive = true;
    const timer = setTimeout(() => {
      api<Hosts>(`/sources/hosts?${key}`)
        .then((hosts) => { if (alive) setLoaded({ key, hosts, failed: '' }); })
        .catch((e: Error) => { if (alive) setLoaded({ key, hosts: null, failed: e.message }); });
    }, ASK_DELAY_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [key, stamp]);
  return loaded?.key === key ? loaded : null;
}

const defaultSite = (service: string) => serviceSpec(service)?.fields.find((f) => f.key === 'site')?.fallback ?? '';

function RemoteRow({ remote, onConnect }: { remote: HostRemote; onConnect: (remote: HostRemote) => void }) {
  const t = useT();
  const spec = remote.service ? serviceSpec(remote.service) : undefined;
  return (
    <li className="host-remote">
      <ServiceIcon icon={spec?.icon} name={spec ? spec.name : remote.host} />
      <span className="host-remote-text">
        <Text weight="semibold">{spec && remote.site !== defaultSite(spec.id) && spec.id !== 'github' ? `${spec.name} · ${remote.host}` : spec?.name ?? remote.host}</Text>
        {remote.url.replace(/\/+$/, '') !== remote.site && <code className="host-remote-url">{remote.name} · {remote.url}</code>}
      </span>
      {remote.connection && remote.reach?.covered !== false && <span className="host-chip ok"><NavIcon name="check" />{remote.connection.account ? t.hosts.connectedAs(remote.connection.account) : t.hosts.connected}</span>}
      {remote.connection && remote.reach?.covered === false && <span className="host-uncovered"><Text type="supporting" color="secondary">{t.hosts.notCovered}</Text><Button size="sm" variant="primary" label={t.hosts.addRepo} onClick={() => window.open(remote.reach?.add_page, '_blank', 'noopener')} /></span>}
      {!remote.connection && spec && <Button size="sm" variant="primary" label={t.hosts.connect(spec.name)} onClick={() => onConnect(remote)} />}
      {!spec && <span className="host-note">{t.hosts.notInCatalogue}</span>}
    </li>
  );
}

function Summary({ hosts }: { hosts: Hosts }) {
  const t = useT();
  if (!hosts.remotes.length) return <Text type="supporting" color="secondary">{hosts.git ? t.hosts.noRemote : t.hosts.unknownAddress}</Text>;
  return null;
}

export const isHost = (service: string | null): service is HostService => service === 'github' || service === 'gitlab';

export function HostDialog({ service, site, own, reconnect, onClose, notify }: { service: HostService; site: string; own: boolean; reconnect?: string; onClose: () => void; notify: Notify }) {
  return <HostSignIn service={service} site={site} own={own} reconnect={reconnect} onClose={onClose} notify={notify} />;
}

export function RemoteConnect({ remote, onClose, notify }: { remote: HostRemote; onClose: () => void; notify: Notify }) {
  if (!isHost(remote.service)) return null;
  const usual = remote.service === 'github' || remote.site === defaultSite(remote.service);
  return <HostDialog service={remote.service} site={usual ? '' : remote.site} own={!usual} onClose={onClose} notify={notify} />;
}

export function HostOffer({ target, connections, onConnection, notify }: { target: HostTarget; connections: ServiceConnection[]; onConnection?: (id: string | null) => void; notify: Notify }) {
  const t = useT();
  const stamp = connections.map((c) => `${c.id}${c.ok}`).join();
  const loaded = useHosts(target, stamp);
  const [connecting, setConnecting] = useState<HostRemote | null>(null);
  const signing = loaded?.hosts?.remotes.find((r) => r.connection)?.connection?.id ?? null;
  useEffect(() => { onConnection?.(signing); }, [signing, onConnection]);
  if (!keyOf(target)) return null;
  if (!loaded) return <div className="host-offer"><Text type="supporting" color="secondary">{t.hosts.looking}</Text></div>;
  if (!loaded.hosts) return <div className="host-offer"><Text type="supporting" color="secondary">{loaded.failed}</Text></div>;
  if (loaded.hosts.git === false) return null;
  const signer = target.url ? loaded.hosts.remotes.find((r) => r.connection)?.connection : undefined;
  return (
    <div className="host-offer">
      <span className="host-title">{t.hosts.title}</span>
      <Summary hosts={loaded.hosts} />
      {signer && <Text type="supporting" color="secondary">{t.hosts.signsClone(signer.name)}</Text>}
      {loaded.hosts.remotes.length > 0 && <ul className="host-remotes">{loaded.hosts.remotes.map((r) => <RemoteRow key={`${r.name}${r.url}`} remote={r} onConnect={setConnecting} />)}</ul>}
      {connecting && <RemoteConnect remote={connecting} onClose={() => setConnecting(null)} notify={notify} />}
    </div>
  );
}

export const hostsView = (connections: ServiceConnection[], notify: Notify) => (target: HostTarget, onConnection: (id: string | null) => void) => <HostOffer target={target} connections={connections} onConnection={onConnection} notify={notify} />;

interface Door { id: string; service: string; own: boolean }
const DOORS: Door[] = [{ id: 'github', service: 'github', own: false }, { id: 'gitlab', service: 'gitlab', own: false }, { id: 'own-gitlab', service: 'gitlab', own: true }];
const isOwnSite = (c: ServiceConnection) => !!c.values.site && c.values.site !== defaultSite(c.service);

export function CodeHosts({ connections, notify }: { connections: ServiceConnection[]; notify: Notify }) {
  const t = useT();
  const [open, setOpen] = useState<Door | null>(null);
  return (
    <div className="code-hosts">
      <span className="intro-overline">{t.hosts.stripTitle}</span>
      <p className="intro-note">{t.hosts.stripLine}</p>
      <div className="code-host-doors">
        {DOORS.map((door) => {
          const known = serviceSpec(door.service);
          if (!known) return null;
          const made = connections.find((c) => c.service === door.service && c.ok && (door.service !== 'gitlab' || isOwnSite(c) === door.own));
          return (
            <button key={door.id} type="button" className={`code-host${made ? ' on' : ''}`} onClick={() => setOpen(door)}>
              <ServiceIcon icon={known.icon} name={known.name} />
              <span className="code-host-text"><b>{door.own ? t.hosts.ownGitlab : known.name}</b><small>{made ? t.hosts.connectedAs(made.account || made.name) : door.own ? t.hosts.ownGitlabLine : t.hosts.open}</small></span>
              {made && <NavIcon name="check" />}
            </button>
          );
        })}
      </div>
      {open && isHost(open.service) && <HostDialog service={open.service} site="" own={open.own} onClose={() => setOpen(null)} notify={notify} />}
    </div>
  );
}
