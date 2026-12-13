import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';

export type HostService = 'github' | 'gitlab';
interface Installation { id: number; account: string; html_url: string; all: boolean; repositories: string[]; total: number }
interface Reach { installations: Installation[]; install_page: string }
type Loaded = { at: 'loading' } | { at: 'failed'; text: string } | { at: 'ready'; reach: Reach };

const SHOWN_REPOS = 6;

function useReach(connection: string) {
  const [loaded, setLoaded] = useState<Loaded>({ at: 'loading' });
  const read = useCallback((anew: boolean) => {
    api<Reach>(`/services/${connection}/repositories${anew ? '?anew=1' : ''}`)
      .then((reach) => setLoaded({ at: 'ready', reach }))
      .catch((e: Error) => setLoaded({ at: 'failed', text: e.message }));
  }, [connection]);
  useEffect(() => {
    read(false);
    const back = () => { if (document.visibilityState === 'visible') read(true); };
    document.addEventListener('visibilitychange', back);
    return () => document.removeEventListener('visibilitychange', back);
  }, [read]);
  return { loaded, read };
}

const open = (url: string) => window.open(url, '_blank', 'noopener');

function InstallationRow({ one }: { one: Installation }) {
  const t = useT();
  const more = one.repositories.length - SHOWN_REPOS;
  return (
    <li className="host-install">
      <span className="host-install-head">
        <span className="host-install-text">
          <Text weight="semibold">{one.account}</Text>
          <Text type="supporting" color="secondary">{one.all ? t.access.allRepos : t.access.chosenRepos(one.total)}</Text>
        </span>
        <Button size="sm" label={t.access.change} onClick={() => open(one.html_url)} />
      </span>
      {one.repositories.length > 0 && (
        <span className="host-repos">
          {one.repositories.slice(0, SHOWN_REPOS).map((name) => <code key={name} className="host-repo">{name}</code>)}
          {more > 0 && <Text type="supporting" color="secondary">{t.access.more(more)}</Text>}
        </span>
      )}
    </li>
  );
}

function GithubReach({ connection }: { connection: string }) {
  const t = useT();
  const { loaded, read } = useReach(connection);
  if (loaded.at === 'loading') return <p className="signin-status" role="status"><span className="signin-spin" aria-hidden="true" />{t.access.reading}</p>;
  if (loaded.at === 'failed') return <div className="signin-failed" role="alert"><Text wordBreak="break-word">{loaded.text}</Text><Button size="sm" variant="ghost" label={t.signin.retry} onClick={() => read(true)} /></div>;
  const { installations, install_page } = loaded.reach;
  return (
    <div className="host-access">
      <span className="host-access-head">
        <Text weight="semibold">{installations.length ? t.access.reaches(installations.length) : t.access.nothing}</Text>
        <Button size="sm" variant="ghost" label={t.access.refresh} onClick={() => read(true)} />
      </span>
      {!installations.length && <Text type="supporting" color="secondary">{t.access.nothingLine}</Text>}
      {installations.length > 0 && <ul className="host-installs">{installations.map((one) => <InstallationRow key={one.id} one={one} />)}</ul>}
      {install_page && <button type="button" className="signin-link link" onClick={() => open(install_page)}><NavIcon name="plus" />{installations.length ? t.access.addAccount : t.access.install}</button>}
    </div>
  );
}

export function HostAccess({ service, connection }: { service: HostService; connection: string }) {
  const t = useT();
  if (service === 'gitlab') return <Text type="supporting" color="secondary">{t.access.gitlabNote}</Text>;
  return <GithubReach connection={connection} />;
}
