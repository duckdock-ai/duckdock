import { existsSync } from 'node:fs';
import { listProjects, listServiceConnections, type Project, type ServiceConnection } from '../db.js';
import { git } from '../platform/gitRun.js';
import { addressOf, hostOf, servesHost, type HostKind } from '../services/hostAccess.js';
import { mode } from '../people/people.ee.js';
import { authorOf, preferredConnection } from '../services/connectionOwner.js';
import type { HostConnection, RepoPlace } from './github.js';

const REMOTE_URL = /^remote\.(.+)\.url\s+(.+)$/;
const REPO_PATH = /^\/?([^/]+)\/([^/]+?)(?:\.git)?\/?$/;
const SCP_PATH = /^[^:]+:(.+)$/;

export interface RepoOfProject extends RepoPlace { host: HostKind; remote: string; url: string; projectId: string }

function repoPath(url: string, address: { url: string }): string | null {
  const scp = url.includes('://') ? null : SCP_PATH.exec(url);
  const path = scp ? `/${scp[1] ?? ''}` : URL.canParse(address.url) ? new URL(address.url).pathname : '';
  const parts = REPO_PATH.exec(path);
  return parts?.[1] && parts[2] ? `${parts[1]}/${parts[2]}` : null;
}

export async function reposOf(project: Pick<Project, 'id' | 'repo_path'>): Promise<RepoOfProject[]> {
  if (!existsSync(project.repo_path)) return [];
  const listed = await git(project.repo_path, 'config', '--get-regexp', '^remote\\..*\\.url$').catch(() => '');
  return listed.split('\n').flatMap((line) => {
    const [, remote = '', url = ''] = REMOTE_URL.exec(line.trim()) ?? [];
    const address = url ? addressOf(url) : null;
    const repo = address ? repoPath(url, address) : null;
    if (!address || !repo) return [];
    return [{ host: hostOf(address.host).kind, site: `https://${address.host}`, repo, remote, url, projectId: project.id }];
  });
}

export async function watchedRepos(host: HostKind): Promise<Map<string, RepoOfProject[]>> {
  const all = (await Promise.all(listProjects().map(reposOf))).flat().filter((one) => one.host === host);
  const byPlace = new Map<string, RepoOfProject[]>();
  for (const one of all) byPlace.set(placeKey(one), [...(byPlace.get(placeKey(one)) ?? []), one]);
  return byPlace;
}

export const placeKey = (place: RepoPlace): string => `${place.site} ${place.repo.toLowerCase()}`;
export const samePlace = (a: RepoPlace, b: RepoPlace): boolean => placeKey(a) === placeKey(b);

const hostName = (site: string): string => (URL.canParse(site) ? new URL(site).hostname : '');
export function syncConnection(service: string, site: string): ServiceConnection | undefined {
  const serving = listServiceConnections().filter((c) => c.service === service && servesHost(c, hostName(site)));
  return serving.find((c) => !c.person_id && c.ok) ?? (mode() === 'local' ? serving.find((c) => c.ok) : undefined);
}
export function actingConnection(service: string, site: string, task: { author: string }): ServiceConnection | undefined {
  const serving = listServiceConnections().filter((c) => c.service === service && c.ok && servesHost(c, hostName(site)));
  return preferredConnection(serving, authorOf(task)) ?? (mode() === 'local' ? serving[0] : undefined);
}
export const asHostConnection = (c: ServiceConnection): HostConnection => ({ id: c.id, viewer: c.person_id ?? '' });
