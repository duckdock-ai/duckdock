import { afterAll, expect, test } from 'bun:test';
import { createServer } from 'node:http';
import { originForm, startProxy } from '../src/agents/adapters/duckdock/proxy.js';

const ASKED = '/src/main.js?v=1';
const site = createServer((request, response) => { response.end(request.url === ASKED ? 'origin form' : 'other form'); }).listen(0, '127.0.0.1');
afterAll(() => { site.close(); });
async function portOf(): Promise<number> {
  if (!site.listening) await new Promise((resolve) => site.once('listening', resolve));
  const address = site.address();
  return address && typeof address === 'object' ? address.port : 0;
}

test('a plain request through the proxy reaches the server with the path only, as a server expects it', () => {
  expect(originForm('GET http://localhost:5173/src/main.js HTTP/1.1')).toBe('GET /src/main.js HTTP/1.1');
  expect(originForm('GET http://localhost:5173 HTTP/1.1')).toBe('GET / HTTP/1.1');
  expect(originForm('GET http://localhost:5173?a=1 HTTP/1.1')).toBe('GET /?a=1 HTTP/1.1');
  expect(originForm('POST https://[::1]:8443/api/x?y=2 HTTP/1.1')).toBe('POST /api/x?y=2 HTTP/1.1');
  expect(originForm('GET /already HTTP/1.1')).toBe('GET /already HTTP/1.1');
});

test('a dev server behind the proxy sees the path of each file the browser asks for', async () => {
  const port = await portOf();
  const proxy = await startProxy(async () => ({ allow: true }), undefined, { privates: true });
  try {
    const answer = await fetch(`http://127.0.0.1:${port}${ASKED}`, { proxy: proxy.url });
    expect(await answer.text()).toBe('origin form');
  } finally { proxy.close(); }
});
