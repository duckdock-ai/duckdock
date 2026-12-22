import { afterEach, expect, test } from 'bun:test';
import { lookup as lookupWithCallback } from 'node:dns';
import { lookup } from 'node:dns/promises';
import { request } from 'node:http';
import { connect } from 'node:net';
import { takeBreaches } from './kit/breaches.js';
import { runFixtureFile } from './kit/process.js';
import { fakeServer } from './kit/server.js';
import { privateAddressesOf } from '../src/platform/net.js';

const RUN_WITHIN_MS = 30_000;
const OUTSIDE_HOST = 'api.openai.com';
const OUTSIDE_PORT = 443;
const REACHED = 'the test reached the network';

afterEach(() => { takeBreaches(); });

const errorOf = (work: Promise<unknown>): Promise<string> => work.then(() => '', (error: unknown) => (error instanceof Error ? error.message : String(error)));

test('a fetch to a host off this machine is refused with the host named, and recorded', async () => {
  expect(await errorOf(fetch(`https://${OUTSIDE_HOST}/v1/models`))).toContain(`${REACHED}: GET https://${OUTSIDE_HOST}/v1/models`);
  expect(takeBreaches()).toEqual([expect.stringContaining(OUTSIDE_HOST)]);
});

test('a socket, an http request, a Bun socket and a WebSocket to a host off this machine are refused', async () => {
  const socket = connect(OUTSIDE_PORT, OUTSIDE_HOST);
  expect(await errorOf(new Promise((done, failed) => { socket.on('connect', done); socket.on('error', failed); }))).toContain(`connect ${OUTSIDE_HOST}`);
  const asked = request({ host: OUTSIDE_HOST, port: OUTSIDE_PORT, path: '/v1/models' });
  expect(await errorOf(new Promise((done, failed) => { asked.on('response', done); asked.on('error', failed); asked.end(); }))).toContain(`GET http:/${'/'}${OUTSIDE_HOST}/v1/models`);
  expect(await errorOf(Bun.connect({ hostname: OUTSIDE_HOST, port: OUTSIDE_PORT, socket: { data: () => undefined } }))).toContain(`connect ${OUTSIDE_HOST}:${OUTSIDE_PORT}`);
  expect(() => new WebSocket(`wss://${OUTSIDE_HOST}/v1/realtime`)).toThrow(`WebSocket wss://${OUTSIDE_HOST}/v1/realtime`);
  expect(takeBreaches()).toHaveLength(4);
});

test('a fake service on 127.0.0.1 and localhost still answers', async () => {
  const service = fakeServer(() => new Response('here'));
  expect(await (await fetch(service.url)).text()).toBe('here');
  expect(await (await fetch(`http://localhost:${service.port}`)).text()).toBe('here');
  await service.stop();
  expect(takeBreaches()).toEqual([]);
});

test('a test whose code swallows the refusal still fails, naming the host it reached', async () => {
  const ran = await runFixtureFile('reachesNetwork.ts');
  expect(ran.output).toContain(`${REACHED}: POST https://api.anthropic.com/v1/messages`);
  expect(ran.code).not.toBe(0);
}, RUN_WITHIN_MS);

test('a fetch through a proxy on this machine goes to the proxy, which is fenced in its turn', async () => {
  const proxy = fakeServer((request) => new Response(`proxied ${new URL(request.url).hostname}`));
  expect(await (await fetch(`http://${OUTSIDE_HOST}/v1/models`, { proxy: proxy.url })).text()).toBe(`proxied ${OUTSIDE_HOST}`);
  await proxy.stop();
  expect(takeBreaches()).toEqual([]);
});

test('a name off this machine is not looked up: it has no address, and names on this machine still resolve', async () => {
  const codeOf = (work: Promise<unknown>): Promise<unknown> => work.then(() => 'resolved', (error: unknown) => (error as { code?: unknown }).code);
  expect(await codeOf(lookup(OUTSIDE_HOST, { all: true }))).toBe('ENOTFOUND');
  expect(await codeOf(new Promise((done, failed) => { lookupWithCallback(OUTSIDE_HOST, (error) => (error ? failed(error) : done(undefined))); }))).toBe('ENOTFOUND');
  expect(await privateAddressesOf(OUTSIDE_HOST)).toEqual([]);
  expect((await lookup('localhost', { all: true })).map((one) => one.address)).toContainEqual(expect.stringMatching(/^(127\.|::1$)/));
  expect((await lookup('93.184.215.14')).address).toBe('93.184.215.14');
  expect(takeBreaches()).toEqual([]);
});
