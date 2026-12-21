import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { api } from '../../cli/src/lib/http.js';
import { remoteTools } from '../../cli/src/lib/remote.js';
import { Transport } from '../../cli/src/lib/output.js';

const LOOPBACK = '127.0.0.1';
const ANY_PORT = 0;
const SHORT_WAIT_MS = 200;
const SLOW_LIMIT_MS = 5_000;

let silent: ReturnType<typeof Bun.serve>;
let closedPort = 0;
const held: (() => void)[] = [];

beforeAll(async () => {
  silent = Bun.serve({ hostname: LOOPBACK, port: ANY_PORT, fetch: () => new Promise<Response>((resolve) => { held.push(() => resolve(new Response())); }) });
  const probe = Bun.serve({ hostname: LOOPBACK, port: ANY_PORT, fetch: () => new Response() });
  closedPort = probe.port ?? 0;
  await probe.stop(true);
});
afterAll(async () => { for (const answer of held) answer(); await silent.stop(true); delete process.env.DUCKDOCK_URL; });

async function failure(url: string): Promise<Transport> {
  process.env.DUCKDOCK_URL = url;
  const caught: unknown = await api('/commands', 'GET', undefined, SHORT_WAIT_MS).then(() => null, (e: unknown) => e);
  if (!(caught instanceof Transport)) throw new Error(`expected a transport failure, got ${String(caught)}`);
  return caught;
}

describe('the command line says why it could not reach DuckDock', () => {
  test('a server that does not answer in time is a timeout that names the wait, not a failed connection', async () => {
    const url = `http://${LOOPBACK}:${silent.port}`;
    const said = await failure(url);
    expect(said.message).toBe(`DuckDock at ${url} did not answer within 0.2 s.`);
    expect(said.type).toBe('server_timeout');
  });

  test('a port nobody listens on is a refused connection', async () => {
    const url = `http://${LOOPBACK}:${closedPort}`;
    const said = await failure(url);
    expect(said.message).toBe(`Couldn't connect to DuckDock at ${url}: the connection was refused, nothing listens there.`);
    expect(said.type).toBe('server_refused');
  });

  test('looking up the commands of a server that does not answer gives up after the wait', async () => {
    process.env.DUCKDOCK_URL = `http://${LOOPBACK}:${silent.port}`;
    const started = Date.now();
    expect(await remoteTools(SHORT_WAIT_MS)).toBeNull();
    expect(Date.now() - started).toBeLessThan(SLOW_LIMIT_MS);
  });
});
