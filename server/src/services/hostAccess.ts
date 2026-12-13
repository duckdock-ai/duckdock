import { listServiceConnections, type ServiceConnection } from '../db.js';
import { authorOf, preferredConnection } from './connectionOwner.js';
import { serviceSpec } from './serviceRegistry.js';
import { connectionValues, storedOf } from './serviceCommands.js';

export const HOST_KINDS = ['github', 'gitlab', 'gitea', 'bitbucket', 'other'] as const;
export type HostKind = (typeof HOST_KINDS)[number];
interface Host { kind: HostKind; service: string | null; user: string; matches: (host: string) => boolean }
const HOSTS: Host[] = [
  { kind: 'github', service: 'github', user: 'x-access-token', matches: (host) => host === 'github.com' },
  { kind: 'gitlab', service: 'gitlab', user: 'oauth2', matches: (host) => host === 'gitlab.com' || /(^|[.-])gitlab([.-]|$)/.test(host) },
  { kind: 'gitea', service: null, user: '', matches: (host) => /gitea|forgejo|codeberg/.test(host) },
  { kind: 'bitbucket', service: null, user: '', matches: (host) => /bitbucket/.test(host) },
];
const OTHER: Host = { kind: 'other', service: null, user: '', matches: () => true };
const SCP_FORM = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/)(.+)$/;
const GITHUB_SLUG = /^[\w.-]+\/[\w.-]+$/;
const GITHUB = 'https://github.com';
const WEB_ADDRESS = /^https?:\/\//;
const HIDDEN = '***';

export const hostOf = (host: string): Host => HOSTS.find((h) => h.matches(host)) ?? OTHER;
export const scpParts = (url: string): RegExpExecArray | null => (url.includes('://') ? null : SCP_FORM.exec(url));

export interface Address { url: string; host: string; site: string }
export function addressOf(url: string): Address | null {
  const raw = url.trim();
  if (GITHUB_SLUG.test(raw)) return { url: `${GITHUB}/${raw}`, host: 'github.com', site: GITHUB };
  const scp = scpParts(raw);
  if (scp) { const host = (scp[1] ?? '').toLowerCase(); return { url: raw, host, site: `https://${host}` }; }
  if (!URL.canParse(raw)) return null;
  const parsed = new URL(raw);
  parsed.username = '';
  parsed.password = '';
  const web = parsed.protocol === 'http:' || parsed.protocol === 'https:';
  return parsed.hostname ? { url: parsed.toString(), host: parsed.hostname.toLowerCase(), site: web ? parsed.origin : `https://${parsed.hostname.toLowerCase()}` } : null;
}

const siteOfConnection = (service: string, values: Record<string, string | undefined>): string => values.site || serviceSpec(service)?.fields.find((f) => f.key === 'site')?.fallback || (service === 'github' ? GITHUB : '');
const hostOfSite = (site: string): string => (URL.canParse(site) ? new URL(site).hostname.toLowerCase() : '');
export const servesHost = (c: Pick<ServiceConnection, 'id' | 'service'>, host: string): boolean => hostOfSite(siteOfConnection(c.service, storedOf(c.id))) === host;

export interface HostCredential { connection: string; service: string; user: string; secret: string }
export interface HostAccess { env: Record<string, string>; tool: Record<string, string>; hide: (text: string) => string }
export const NO_ACCESS: HostAccess = { env: {}, tool: {}, hide: (text) => text };

export async function credentialOf(c: ServiceConnection): Promise<HostCredential | null> {
  const user = HOSTS.find((h) => h.service === c.service)?.user ?? '';
  const values = await connectionValues(c);
  const secret = values.access_token || values.token || '';
  return user && secret ? { connection: c.id, service: c.service, user, secret } : null;
}

export async function hostCredential(service: string, host: string, task: { author: string }): Promise<HostCredential | null> {
  const found = preferredConnection(listServiceConnections().filter((c) => c.service === service && servesHost(c, host)), authorOf(task));
  return found ? credentialOf(found) : null;
}

const basicOf = (credential: HostCredential) => Buffer.from(`${credential.user}:${credential.secret}`).toString('base64');
export const hiding = (credential: HostCredential) => (text: string): string => [credential.secret, basicOf(credential)].reduce((out, secret) => out.split(secret).join(HIDDEN), text);

export function accessFor(address: Address, credential: HostCredential | null): HostAccess {
  if (!credential) return NO_ACCESS;
  const env: Record<string, string> = WEB_ADDRESS.test(address.url) ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: `http.${address.site}/.extraheader`, GIT_CONFIG_VALUE_0: `Authorization: Basic ${basicOf(credential)}` } : {};
  return { env, tool: credential.service === 'github' ? { GH_TOKEN: credential.secret } : {}, hide: hiding(credential) };
}

export async function remoteAccess(url: string, task: { author: string }): Promise<HostAccess> {
  const address = addressOf(url);
  const service = address && hostOf(address.host).service;
  if (!address || !service) return NO_ACCESS;
  return accessFor(address, await hostCredential(service, address.host, task));
}
