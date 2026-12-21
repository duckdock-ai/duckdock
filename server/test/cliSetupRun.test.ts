import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CLI = join(import.meta.dir, '..', '..', 'cli', 'bin', 'duckdock.mjs');
const LOOPBACK = '127.0.0.1';
const ANY_PORT = 0;
const CLI_WITHIN_MS = 60_000;
const NOT_FOUND = 404;

interface Asked { method: string; path: string }
const servers: ReturnType<typeof Bun.serve>[] = [];
afterEach(async () => { for (const one of servers.splice(0)) await one.stop(true); });

function duckdock(ready: boolean) {
  const asked: Asked[] = [];
  const steps = [{ id: 'agent', state: ready ? 'done' : 'todo', title: 'Agent', required: true, value: ready ? 'Connected' : 'Not connected', hint: '', checkable: true, fix: null }];
  const server = Bun.serve({
    hostname: LOOPBACK, port: ANY_PORT,
    fetch: (request) => {
      const url = new URL(request.url);
      asked.push({ method: request.method, path: `${url.pathname}${url.search}` });
      if (url.pathname === '/healthz') return new Response('ok');
      if (url.pathname === '/mcp/operator') return Response.json({ jsonrpc: '2.0', id: 1, result: { tools: [] } });
      if (url.pathname === '/api/setup') return Response.json({ ready, later: false, steps });
      if (url.pathname === '/api/setup/check') return Response.json({ ok: true, detail: 'Answered' });
      if (url.pathname === '/api/people/owner-link') return Response.json({ path: '/owner/once' });
      return new Response('', { status: NOT_FOUND });
    },
  });
  servers.push(server);
  return { url: `http://${LOOPBACK}:${server.port}`, asked };
}

async function cli(url: string, args: string[]): Promise<string> {
  const env = { ...process.env, DUCKDOCK_URL: url, DUCKDOCK_HOME: mkdtempSync(join(tmpdir(), 'duckdock-cli-')), DUCKDOCK_NO_DIALOGS: '1', NO_COLOR: '1' };
  const ran = Bun.spawn(['bun', CLI, ...args], { env, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  const [out] = await Promise.all([new Response(ran.stdout).text(), ran.exited]);
  return out;
}

test('setup with DuckDock already running says it is ready and does not ask to start it', async () => {
  const { url } = duckdock(true);
  const said = await cli(url, ['setup', '--non-interactive', '--no-open', '--no-check']);
  expect(said).toContain('DuckDock is ready');
  expect(said).not.toContain('Nothing else was checked');
  expect(said).not.toContain('runs in this terminal');
}, CLI_WITHIN_MS);

test('a bare duckdock before setup is done asks for the setup once and sends no real model request', async () => {
  const { url, asked } = duckdock(false);
  await cli(url, []);
  expect(asked.filter((one) => one.path === '/api/setup/check')).toEqual([]);
  expect(asked.filter((one) => one.method === 'GET' && one.path === '/api/setup')).toHaveLength(1);
}, CLI_WITHIN_MS);
