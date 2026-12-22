import { afterAll, expect, test } from 'bun:test';
import { startProxy, type Proxy } from '../src/agents/adapters/duckdock/proxy.js';
import { fakeServer, fakeStream, streamEnd, type StreamSocket } from './kit/server.js';

const PART = 'the first part of the file';
const WHOLE = 'the whole file';
const FULL_LENGTH = 1000;
const HEAD_END = '\r\n\r\n';
const ESTABLISHED = `HTTP/1.1 200 Connection Established${HEAD_END}`;
const NOTHING_HERE = '::1';
const SECOND = '127.0.0.1';

const server = fakeServer(() => new Response('reached over IPv4'));
afterAll(() => server.stop());

const allowAll = async () => ({ allow: true });
const portOf = (proxy: Proxy): number => Number(new URL(proxy.url).port);
const breaks = (socket: StreamSocket, before = '') => { socket.write(`${before}${PART}`); socket.terminate(); };
const asked = (received: string): boolean => received.endsWith(HEAD_END);

test('a download cut by the server fails in the tunnel instead of ending as if it were whole', async () => {
  const upstream = fakeStream((socket, received) => { if (received === '') breaks(socket); });
  const proxy = await startProxy(allowAll);
  try {
    const seen = await streamEnd(portOf(proxy), `CONNECT ${SECOND}:${upstream.port} HTTP/1.1${HEAD_END}`);
    expect(seen.reset).toBe(true);
    expect(seen.text).not.toContain('502');
  } finally { proxy.close(); upstream.stop(); }
});

test('a plain request cut by the server fails instead of ending as if it were whole', async () => {
  const upstream = fakeStream((socket, received) => { if (asked(received)) breaks(socket, `HTTP/1.1 200 OK\r\nContent-Length: ${FULL_LENGTH}${HEAD_END}`); });
  const proxy = await startProxy(allowAll);
  try {
    const seen = await streamEnd(portOf(proxy), `GET http://${SECOND}:${upstream.port}/file HTTP/1.1\r\nHost: ${SECOND}${HEAD_END}`);
    expect(seen.reset).toBe(true);
    expect(seen.text).not.toContain('502');
  } finally { proxy.close(); upstream.stop(); }
});

test('a server that finishes its answer ends the tunnel and the plain request cleanly', async () => {
  const upstream = fakeStream((socket, received) => { if (asked(received)) socket.end(WHOLE); });
  const proxy = await startProxy(allowAll);
  try {
    expect(await streamEnd(portOf(proxy), `CONNECT ${SECOND}:${upstream.port} HTTP/1.1${HEAD_END}hello${HEAD_END}`)).toEqual({ text: `${ESTABLISHED}${WHOLE}`, reset: false });
    expect(await streamEnd(portOf(proxy), `GET http://${SECOND}:${upstream.port}/ HTTP/1.1\r\nHost: ${SECOND}${HEAD_END}`)).toEqual({ text: WHOLE, reset: false });
  } finally { proxy.close(); upstream.stop(); }
});

test('a name whose first address has no server is reached at its next address', async () => {
  const proxy = await startProxy(allowAll, undefined, { resolve: async () => [{ address: NOTHING_HERE }, { address: SECOND }] });
  try {
    const answer = await fetch(`http://dual.example.org:${server.port}/`, { proxy: proxy.url });
    expect(await answer.text()).toBe('reached over IPv4');
  } finally { proxy.close(); }
});

test('every private address a name resolves to is checked before any of them is reached', async () => {
  const seen: string[] = [];
  const allowed = new Set(['inner.example.org:80', '10.255.0.1:80']);
  const check = async (host: string) => { seen.push(host); return { allow: allowed.has(host), reason: `${host} is closed` }; };
  const proxy = await startProxy(check, undefined, { privates: true, resolve: async () => [{ address: '10.255.0.1' }, { address: '10.255.0.2' }] });
  try {
    const refused = await fetch('http://inner.example.org/', { proxy: proxy.url });
    expect([refused.status, await refused.text()]).toEqual([403, '10.255.0.2:80 is closed']);
    expect(seen).toEqual(['inner.example.org:80', '10.255.0.1:80', '10.255.0.2:80']);
  } finally { proxy.close(); }
});
