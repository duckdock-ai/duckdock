import { lookup } from 'node:dns/promises';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { networkInterfaces } from 'node:os';
import { isLoopbackAddress, isPrivateAddress, isPrivateName } from '../../../platform/net.js';
import { NETWORK_ASK, type RunSpec } from '../types.js';

export const HEAD_BYTES = 16_384;
const HTTP_PORT = 80;
const HTTPS_PORT = 443;
const LOOPBACK = '127.0.0.1';
const HEAD_END = '\r\n\r\n';
const LOCAL_NAME = 'localhost';
const UNSPECIFIED = ['0.0.0.0', '::'];
const MAPPED = /^::ffff:/;
const FORBIDDEN = '403 Forbidden';
const WEB_PORTS = [HTTP_PORT, HTTPS_PORT];

export type HostCheck = (host: string) => Promise<{ allow: boolean; reason?: string }>;
export type LocalAnswer = (path: string, body: string) => Promise<string | null>;
export interface Proxy { url: string; close(): void; refused(): string[] }
export const LOCAL_BODY_BYTES = 1_048_576;
const LENGTH_HEADER = /^content-length:\s*(\d+)\s*$/im;
const LOCAL_METHOD = 'POST';

interface Target { host: string; port: number; tunnel: boolean }

export function targetOf(head: string): Target | null {
  const [method = '', target = ''] = head.split('\r\n', 1)[0]?.split(' ') ?? [];
  if (method === 'CONNECT') {
    const at = target.lastIndexOf(':');
    const port = Number(target.slice(at + 1));
    return at > 0 && port > 0 ? { host: target.slice(0, at).replace(/^\[|\]$/g, ''), port, tunnel: true } : null;
  }
  try {
    const url = new URL(target);
    return { host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port) || (url.protocol === 'https:' ? HTTPS_PORT : HTTP_PORT), tunnel: false };
  } catch { return null; }
}

const HOP_HEADERS = /^(connection|proxy-connection|keep-alive):/i;
export function closingHead(head: Buffer, end: number): Buffer {
  const lines = head.subarray(0, end).toString('latin1').split('\r\n').filter((line, i) => i === 0 || !HOP_HEADERS.test(line));
  return Buffer.concat([Buffer.from(`${[...lines, 'Connection: close'].join('\r\n')}${HEAD_END}`, 'latin1'), head.subarray(end + HEAD_END.length)]);
}

function refuse(client: Socket, status: string, reason: string) {
  client.end(`HTTP/1.1 ${status}\r\nContent-Type: text/plain\r\nConnection: close\r\nContent-Length: ${Buffer.byteLength(reason)}\r\n\r\n${reason}`);
}

function relay(client: Socket, target: Target, initial: Buffer) {
  const upstream = connect(target.port, target.host, () => {
    if (target.tunnel) client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (initial.length) upstream.write(initial);
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on('error', () => refuse(client, '502 Bad Gateway', `could not reach ${target.host}`));
  client.on('error', () => upstream.destroy());
  client.on('close', () => upstream.destroy());
}

const named = (host: string, port: number) => `${host.includes(':') ? `[${host}]` : host}:${port}`;
const ownAddresses = () => new Set([...UNSPECIFIED, ...Object.values(networkInterfaces()).flatMap((all) => (all ?? []).map((one) => one.address))]);
export const isLocalAddress = (raw: string): boolean => { const address = raw.replace(MAPPED, ''); return isLoopbackAddress(address) || ownAddresses().has(address); };

export type Resolve = (host: string) => Promise<{ address: string }[]>;
const resolveAll: Resolve = (host) => lookup(host, { all: true }).catch(() => []);
export interface ProxyWays { privates?: boolean; resolve?: Resolve }
const hostOfTarget = (target: string): string => (target.startsWith('[') ? target.slice(1, target.indexOf(']')) : target.slice(0, target.lastIndexOf(':') < 0 ? target.length : target.lastIndexOf(':')));
export const privateReach = (guard: RunSpec['guard']): HostCheck => async (target) => (isPrivateName(hostOfTarget(target)) ? guard(NETWORK_ASK, { host: target }, false) : { allow: true });

type Reached = { address: string } | { status: string; reason: string };
async function reached(target: Target, check: HostCheck, ways: ProxyWays, refused: Set<string>): Promise<Reached> {
  const where = await reachedFrom(target, check, ways);
  if (!('address' in where) && where.status === FORBIDDEN) refused.add(WEB_PORTS.includes(target.port) ? target.host : named(target.host, target.port));
  return where;
}
async function reachedFrom(target: Target, check: HostCheck, ways: ProxyWays): Promise<Reached> {
  const asked = await check(named(target.host, target.port));
  if (!asked.allow) return { status: FORBIDDEN, reason: asked.reason ?? `${target.host} is not allowed` };
  const found = await (ways.resolve ?? resolveAll)(target.host);
  const [first] = found;
  if (!first) return { status: '502 Bad Gateway', reason: `could not resolve ${target.host}` };
  const inner = ways.privates ? found.find((one) => isPrivateAddress(one.address.replace(MAPPED, '')) && !isLocalAddress(one.address)) : undefined;
  if (inner) {
    const asked = await check(named(inner.address.replace(MAPPED, ''), target.port));
    if (!asked.allow) return { status: FORBIDDEN, reason: asked.reason ?? `${target.host} is in the private network` };
  }
  if (!found.some((one) => isLocalAddress(one.address))) return { address: first.address };
  const local = await check(named(LOCAL_NAME, target.port));
  return local.allow ? { address: first.address } : { status: FORBIDDEN, reason: local.reason ?? `${target.host} is this machine` };
}

function answered(client: Socket, status: string, text: string) {
  client.end(`HTTP/1.1 ${status}\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}`);
}

function localRequest(head: string): string | null {
  const [method = '', target = ''] = head.split('\r\n', 1)[0]?.split(' ') ?? [];
  return method === LOCAL_METHOD && target.startsWith('/') ? target : null;
}

function serveLocal(client: Socket, path: string, first: Buffer, length: number, local: LocalAnswer) {
  if (length > LOCAL_BODY_BYTES) { refuse(client, '413 Payload Too Large', 'too large'); return; }
  let body = first;
  const done = () => {
    void local(path, body.subarray(0, length).toString('utf8')).then(
      (text) => (text === null ? refuse(client, '404 Not Found', 'not here') : answered(client, '200 OK', text)),
      (error: unknown) => refuse(client, '500 Internal Server Error', error instanceof Error ? error.message : String(error)),
    );
  };
  if (body.length >= length) { done(); return; }
  const more = (chunk: Buffer) => {
    body = Buffer.concat([body, chunk]);
    if (body.length < length) return;
    client.off('data', more);
    done();
  };
  client.on('data', more);
  client.resume();
}

function serve(client: Socket, check: HostCheck, local: LocalAnswer | undefined, ways: ProxyWays, refused: Set<string>) {
  let head = Buffer.alloc(0);
  const onData = (chunk: Buffer) => {
    head = Buffer.concat([head, chunk]);
    const end = head.indexOf(HEAD_END);
    if (end === -1 && head.length < HEAD_BYTES) return;
    client.off('data', onData);
    client.pause();
    const text = end === -1 ? '' : head.toString('latin1', 0, end);
    const path = local ? localRequest(text) : null;
    if (path && local) { serveLocal(client, path, head.subarray(end + HEAD_END.length), Number(LENGTH_HEADER.exec(text)?.[1] ?? 0), local); return; }
    const target = end === -1 ? null : targetOf(text);
    if (!target) { refuse(client, '400 Bad Request', 'not a proxy request'); return; }
    void reached(target, check, ways, refused).then((where) => {
      if (!('address' in where)) { refuse(client, where.status, where.reason); return; }
      relay(client, { ...target, host: where.address }, target.tunnel ? head.subarray(end + HEAD_END.length) : closingHead(head, end));
    });
  };
  client.on('data', onData);
  client.on('error', () => client.destroy());
}

export function startProxy(check: HostCheck, local?: LocalAnswer, ways: ProxyWays = {}): Promise<Proxy> {
  const refused = new Set<string>();
  const server: Server = createServer((client) => serve(client, check, local, ways, refused));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK, () => {
      const address = server.address();
      if (!address || typeof address === 'string') { reject(new Error('the proxy did not get a port')); return; }
      resolve({ url: `http://${LOOPBACK}:${address.port}`, close: () => server.close(), refused: () => [...refused] });
    });
  });
}
