import { afterAll, expect, test } from 'bun:test';
import { startProxy } from '../src/agents/adapters/duckdock/proxy.js';
import { fakeServer } from './kit/server.js';

const NOTHING_HERE = '::1';
const SECOND = '127.0.0.1';

const server = fakeServer(() => new Response('reached over IPv4'));
afterAll(() => server.stop());

const allowAll = async () => ({ allow: true });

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
