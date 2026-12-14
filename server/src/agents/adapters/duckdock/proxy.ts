import { connect, createServer, type Server, type Socket } from 'node:net';

export const HEAD_BYTES = 16_384;
const HTTP_PORT = 80;
const HTTPS_PORT = 443;
const LOOPBACK = '127.0.0.1';
const HEAD_END = '\r\n\r\n';

export type HostCheck = (host: string) => Promise<{ allow: boolean; reason?: string }>;
export type LocalAnswer = (path: string, body: string) => Promise<string | null>;
export interface Proxy { url: string; close(): void }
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

function serve(client: Socket, check: HostCheck, local?: LocalAnswer) {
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
    void check(target.host).then((verdict) => {
      if (!verdict.allow) { refuse(client, '403 Forbidden', verdict.reason ?? `${target.host} is not allowed`); return; }
      relay(client, target, target.tunnel ? head.subarray(end + HEAD_END.length) : closingHead(head, end));
    });
  };
  client.on('data', onData);
  client.on('error', () => client.destroy());
}

export function startProxy(check: HostCheck, local?: LocalAnswer): Promise<Proxy> {
  const server: Server = createServer((client) => serve(client, check, local));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, LOOPBACK, () => {
      const address = server.address();
      if (!address || typeof address === 'string') { reject(new Error('the proxy did not get a port')); return; }
      resolve({ url: `http://${LOOPBACK}:${address.port}`, close: () => server.close() });
    });
  });
}
