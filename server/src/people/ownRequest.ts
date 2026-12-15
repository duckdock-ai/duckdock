import { BlockList, isIPv4, isIPv6 } from 'node:net';
import type { MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { HTTP, type Env } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { LOCAL_HEADER, REQUEST_HEADER } from '../platform/request.shared.js';

const Settings = z.object({ DUCKDOCK_HOST: z.string().optional(), DUCKDOCK_ALLOWED_HOSTS: z.string().optional() });
const OWN_NAMES = ['localhost'];
const ANY_ADDRESS = ['0.0.0.0', '::', ''];
const READS = ['GET', 'HEAD', 'OPTIONS'];
const JSON_TYPE = 'application/json';
const MARKS = [REQUEST_HEADER, LOCAL_HEADER, 'authorization'];

const LOOPBACK_V4 = { network: '127.0.0.0', prefix: 8 };
const LOOPBACK_V4_IN_V6 = { network: '::ffff:127.0.0.0', prefix: 104 };
const LOOPBACK = new BlockList();
LOOPBACK.addSubnet(LOOPBACK_V4.network, LOOPBACK_V4.prefix, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');
LOOPBACK.addSubnet(LOOPBACK_V4_IN_V6.network, LOOPBACK_V4_IN_V6.prefix, 'ipv6');
const isLoopback = (name: string) => (isIPv4(name) && LOOPBACK.check(name, 'ipv4')) || (isIPv6(name) && LOOPBACK.check(name, 'ipv6'));

const nameOf = (host: string) => host.toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '').replace(/\.$/, '');

function ownNames(env: NodeJS.ProcessEnv = process.env): string[] {
  const settings = Settings.parse(env);
  const listed = (settings.DUCKDOCK_ALLOWED_HOSTS ?? '').split(',').map((one) => nameOf(one.trim())).filter(Boolean);
  const listening = nameOf(settings.DUCKDOCK_HOST ?? '');
  return [...OWN_NAMES, ...listed, ...(ANY_ADDRESS.includes(listening) ? [] : [listening])];
}

function hostIsOurs(host: string | undefined, names: string[]): boolean {
  if (!host) return true;
  const name = nameOf(host);
  return isLoopback(name) || names.includes(name);
}

function originIsOurs(origin: string | undefined, host: string | undefined, names: string[]): boolean {
  if (origin === undefined) return true;
  const parsed = URL.parse(origin);
  if (!parsed || !host || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) return false;
  return parsed.host.toLowerCase() === host.toLowerCase() && hostIsOurs(parsed.host, names);
}

const marked = (header: (name: string) => string | undefined) => (header('content-type') ?? '').toLowerCase().split(';')[0]?.trim() === JSON_TYPE || MARKS.some((name) => header(name) !== undefined);

export const ownRequest: MiddlewareHandler<Env> = async (c, next) => {
  const names = ownNames();
  const host = c.req.header('host');
  const header = (name: string) => c.req.header(name);
  const ours = hostIsOurs(host, names) && originIsOurs(c.req.header('origin'), host, names) && (READS.includes(c.req.method) || marked(header));
  if (!ours) return c.json({ error: m().foreignRequest }, HTTP.forbidden);
  return next();
};
