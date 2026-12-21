import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { installRootOf, launchRootOf } from '../../../server/src/admin/startAtLogin.js';

const DEFAULT_PORT = 4400;
const DEFAULT_WEB_PORT = 4401;
export const LOOPBACK = '127.0.0.1';
const ANY_ADDRESS = '0.0.0.0';

export function useProfile(name: string) {
  if (!/^[a-z0-9][a-z0-9-]{0,30}$/.test(name)) throw new Error(`A profile name is lowercase letters, digits and dashes: "${name}" is not.`);
  process.env.DUCKDOCK_PROFILE = name;
  process.env.DUCKDOCK_HOME ??= join(homedir(), `.duckdock-${name}`);
}
export const profile = () => process.env.DUCKDOCK_PROFILE ?? '';
export const home = () => process.env.DUCKDOCK_HOME ?? join(homedir(), '.duckdock');
export const root = fileURLToPath(new URL('../../..', import.meta.url));
export const installRoot = () => installRootOf(root);
export const launchRoot = () => launchRootOf(root);

const placed = z.object({ port: z.number().int(), web_port: z.number().int(), host: z.string(), allowed_hosts: z.string() });
export type Placed = z.infer<typeof placed>;
const placeFile = () => join(home(), 'service.json');
function written(): Partial<Placed> {
  try { return placed.partial().parse(JSON.parse(readFileSync(placeFile(), 'utf8'))); } catch { return {}; }
}
export function writePlace(place: Placed) { mkdirSync(home(), { recursive: true }); writeFileSync(placeFile(), `${JSON.stringify(place, null, 2)}\n`); }

const number = (name: string) => { const raw = process.env[name]; return raw && Number.isInteger(Number(raw)) ? Number(raw) : undefined; };
export const place = (): Placed => {
  const saved = written();
  return { port: number('DUCKDOCK_PORT') ?? saved.port ?? DEFAULT_PORT, web_port: number('DUCKDOCK_WEB_PORT') ?? saved.web_port ?? DEFAULT_WEB_PORT, host: process.env.DUCKDOCK_HOST ?? saved.host ?? LOOPBACK, allowed_hosts: process.env.DUCKDOCK_ALLOWED_HOSTS ?? saved.allowed_hosts ?? '' };
};
export const hostNames = (list: string): string => list.split(',').map((name) => name.trim()).filter(Boolean).join(',');
export const placeEnv = (place: Placed): Record<string, string> => ({ DUCKDOCK_PORT: String(place.port), DUCKDOCK_WEB_PORT: String(place.web_port), DUCKDOCK_HOST: place.host, ...(place.allowed_hosts ? { DUCKDOCK_ALLOWED_HOSTS: place.allowed_hosts } : {}) });
export const isLoopback = (host: string) => host === LOOPBACK || host === 'localhost' || host === '::1';
export const serverUrl = () => process.env.DUCKDOCK_URL ?? `http://${LOOPBACK}:${place().port}`;
export const interfaceUrl = () => { const { host, web_port } = place(); return `http://${host === ANY_ADDRESS ? LOOPBACK : host}:${web_port}`; };
export const localKeyFile = () => join(home(), 'local.key');
export const localKey = () => (existsSync(localKeyFile()) ? readFileSync(localKeyFile(), 'utf8').trim() : '');
export const COMMAND = 'duckdock';
export const say = (command: string) => `${COMMAND} ${profile() ? `--profile ${profile()} ` : ''}${command}`;
