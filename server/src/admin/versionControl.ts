import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { define, type Actor } from '../platform/command.js';
import { git } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { manage, orRefuse } from '../projects/projectCommands.js';
import { coverage, type Coverage } from '../services/hostRepos.js';
import { findConnection, preferredConnection, viewerOf, visibleConnections } from '../services/connectionOwner.js';
import { NO_ACCESS, accessFor, addressOf, credentialOf, hostOf, remoteAccess, scpParts, servesHost, type HostAccess, type HostKind } from '../services/hostAccess.js';

const FETCH_LINE = /^(\S+)\s+(\S+)\s+\(fetch\)$/;

export interface Remote { name: string; url: string; host: string; site: string; kind: HostKind; service: string | null; connection: { id: string; name: string; account: string } | null; reach: Coverage | null }
export interface Hosts { git: boolean | null; folder: string; remotes: Remote[] }

function connectionFor(service: string | null, host: string, viewer: string): Remote['connection'] {
  if (!service) return null;
  const found = preferredConnection(visibleConnections(viewer).filter((c) => c.ok && c.service === service && servesHost(c, host)), viewer);
  return found ? { id: found.id, name: found.name, account: found.account } : null;
}

const slugOf = (url: string): string => {
  const scp = scpParts(url);
  const path = scp ? scp[2] ?? '' : URL.canParse(url) ? new URL(url).pathname : '';
  return path.replace(/^\/+/, '').replace(/\.git$/, '').replace(/\/+$/, '');
};

async function remoteOf(name: string, url: string, viewer: string): Promise<Remote | null> {
  const address = addressOf(url);
  if (!address) return null;
  const host = hostOf(address.host);
  const connection = connectionFor(host.service, address.host, viewer);
  const reach = connection && host.kind === 'github' ? await coverage(connection.id, slugOf(address.url)) : null;
  return { name, url: address.url, host: address.host, site: address.site, kind: host.kind, service: host.service, connection, reach };
}

async function folderHosts(path: string, viewer: string): Promise<Hosts> {
  const folder = resolve(path.trim());
  if (!existsSync(folder)) throw new Error(m().folderNotFound(folder));
  if (!existsSync(join(folder, '.git'))) return { git: false, folder, remotes: [] };
  const listed = await git(folder, 'remote', '-v').catch(() => '');
  const found = await Promise.all(listed.split('\n').map((line) => FETCH_LINE.exec(line.trim())).flatMap((line) => (line ? [remoteOf(line[1] ?? '', line[2] ?? '', viewer)] : [])));
  const remotes = found.filter((r): r is Remote => r !== null);
  return { git: true, folder, remotes };
}

export async function cloneAccess(address: string, connection: string | undefined, actor: Actor): Promise<{ url: string; access: HostAccess }> {
  const found = addressOf(address);
  const viewer = viewerOf(actor);
  const chosen = connection ? findConnection(connection, viewer) : undefined;
  const host = found && hostOf(found.host);
  if (!found || !host?.service || (chosen && chosen.service !== host.service)) return { url: address, access: NO_ACCESS };
  const access = chosen ? accessFor(found, await credentialOf(chosen)) : await remoteAccess(found.url, { author: viewer });
  return { url: access.env.GIT_CONFIG_COUNT ? found.url : address, access };
}

export const sourceHosts = define({
  name: 'source.hosts',
  effect: 'read',
  description: 'Where the code of a folder on this machine or of a repository address lives. For a folder (path): whether it is a git repository and each of its remotes; for an address (url, or a GitHub owner/name): that one remote. Each remote carries its address without any password, its host, the kind of host (github, gitlab, gitea, bitbucket, other), the service of the connection catalogue that serves it (github, gitlab, or none) with the site to connect it to, and the working connection for exactly that host that the person may use (their own first, then a shared one) when there is one, and for GitHub whether DuckDock\'s app reaches that repository (with the GitHub page that adds it). Nothing is fetched and nothing changes; suggest connecting the service when a remote has a service and no connection.',
  input: z.object({ path: z.string().optional(), url: z.string().optional() }),
  run: ({ path, url }, actor): Promise<Hosts> => {
    manage(actor);
    const viewer = viewerOf(actor);
    return orRefuse(async () => {
      if (path?.trim()) return folderHosts(path, viewer);
      const remote = url?.trim() ? await remoteOf('origin', url, viewer) : null;
      return { git: null, folder: '', remotes: remote ? [remote] : [] };
    });
  },
});
