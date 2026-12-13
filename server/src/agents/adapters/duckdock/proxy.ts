import { connect, createServer, type Server, type Socket } from 'node:net';

export const HEAD_BYTES = 16_384;
const HTTP_PORT = 80;
const HTTPS_PORT = 443;
const LOOPBACK = '127.0.0.1';
const HEAD_END = '\r\n\r\n';

export type HostCheck = (host: string) => Promise<{ allow: boolean; reason?: string }>;
export interface Proxy { url: string; close(): void }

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

function serve(client: Socket, check: HostCheck) {
  let head = Buffer.alloc(0);
  const onData = (chunk: Buffer) => {
    head = Buffer.concat([head, chunk]);
    const end = head.indexOf(HEAD_END);
    if (end === -1 && head.length < HEAD_BYTES) return;
    client.off('data', onData);
    client.pause();
    const target = end === -1 ? null : targetOf(head.toString('latin1'));
    if (!target) { refuse(client, '400 Bad Request', 'not a proxy request'); return; }
    void check(target.host).then((verdict) => {
      if (!verdict.allow) { refuse(client, '403 Forbidden', verdict.reason ?? `${target.host} is not allowed`); return; }
      relay(client, target, target.tunnel ? head.subarray(end + HEAD_END.length) : closingHead(head, end));
    });
  };
  client.on('data', onData);
  client.on('error', () => client.destroy());
}

export function startProxy(check: HostCheck): Promise<Proxy> {
  const server: Server = createServer((client) => serve(client, check));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK, () => {
      const address = server.address();
      if (!address || typeof address === 'string') { reject(new Error('the proxy did not get a port')); return; }
      resolve({ url: `http://${LOOPBACK}:${address.port}`, close: () => server.close() });
    });
  });
}
