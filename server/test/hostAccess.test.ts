import { afterAll, beforeAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 30_000;
const SHORT_LIVED_S = 30;
const LONG_LIVED_S = 7200;
const gate: { held: Promise<void> | null; release: () => void } = { held: null, release: () => undefined };
const host = { refreshes: 0, issued: 0, access: '', refresh: '', pending: 1, lifetime: SHORT_LIVED_S, refuseRefresh: false, secrets: 0, redirects: [] as string[] };

function issue(lifetime: number) {
  host.issued += 1;
  host.access = `access-${host.issued}`;
  host.refresh = `refresh-${host.issued}`;
  return Response.json({ access_token: host.access, refresh_token: host.refresh, expires_in: lifetime, token_type: 'Bearer' });
}

async function token(request: Request) {
  const form = new URLSearchParams(await request.text());
  if (form.get('client_secret')) host.secrets += 1;
  if (form.get('grant_type') === 'refresh_token') {
    host.refreshes += 1;
    host.redirects.push(form.get('redirect_uri') ?? '');
    if (gate.held) await gate.held;
    return host.refuseRefresh || form.get('refresh_token') !== host.refresh ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : issue(host.lifetime);
  }
  if (host.pending > 0) { host.pending -= 1; return Response.json({ error: 'authorization_pending' }, { status: 400 }); }
  return issue(host.lifetime);
}

const place = { site: '' };
const gitlab = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: async (request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === '/oauth/authorize_device') return Response.json({ device_code: 'device', user_code: '0A44L90H', verification_uri: `${place.site}/oauth/device`, expires_in: 300, interval: 1 });
    if (path === '/oauth/token') return token(request);
    if (path === '/api/v4/user') return request.headers.get('authorization') === `Bearer ${host.access}` ? Response.json({ username: 'duck' }) : Response.json({ message: '401 Unauthorized' }, { status: 401 });
    return new Response('{}', { status: 404 });
  },
});
const site = `http://127.0.0.1:${gitlab.port}`;
place.site = site;
const started = z.object({ flow: z.string(), user_code: z.string() });
const polled = z.union([z.object({ state: z.literal('pending') }), z.object({ state: z.literal('done'), id: z.string(), ok: z.boolean() })]);
const checked = z.object({ ok: z.boolean(), reason: z.string() });

let dock: Instance;
beforeAll(async () => { dock = await startInstance(); });
afterAll(async () => { await dock.stop(); await gitlab.stop(true); });

async function grantAccess(connection?: string): Promise<string> {
  host.pending = 1;
  const start = await dock.call('host.device_start', { service: 'gitlab', site, client_id: 'instance-app', for: 'shared', ...(connection ? { connection } : {}) }, started);
  expect(start.user_code).toBe('0A44L90H');
  expect((await dock.call('host.device_poll', { flow: start.flow }, polled)).state).toBe('pending');
  const done = await dock.call('host.device_poll', { flow: start.flow }, polled);
  if (done.state !== 'done') throw new Error('the code was not taken');
  expect(done.ok).toBe(true);
  return done.id;
}

test('access granted with a code is refreshed once for requests that find it stale together, with the registered redirect and never a secret', async () => {
  host.lifetime = SHORT_LIVED_S;
  const id = await grantAccess();
  const before = host.refreshes;
  gate.held = new Promise<void>((resolve) => { gate.release = resolve; });
  const first = dock.call('service.check', { id }, checked);
  const second = dock.call('service.check', { id }, checked);
  while (host.refreshes === before) await dock.call('host.options', { service: 'gitlab' }, z.unknown());
  await dock.call('host.options', { service: 'gitlab' }, z.unknown());
  gate.release();
  gate.held = null;
  const both = await Promise.all([first, second]);
  expect(both.every((one) => one.ok)).toBe(true);
  expect(host.refreshes - before).toBe(1);
  expect(host.secrets).toBe(0);
  expect(host.redirects.at(-1)).toBe('https://duckdock.ai/oauth/gitlab');
}, TEST_WITHIN_MS);

test('a refused refresh asks to reconnect, and reconnecting keeps the same connection', async () => {
  host.lifetime = SHORT_LIVED_S;
  const id = await grantAccess();
  host.refuseRefresh = true;
  expect(await dock.call('service.check', { id }, checked)).toMatchObject({ ok: false, reason: 'sign_in' });
  host.refuseRefresh = false;
  host.lifetime = LONG_LIVED_S;
  expect(await grantAccess(id)).toBe(id);
  expect((await dock.call('service.check', { id }, checked)).ok).toBe(true);
}, TEST_WITHIN_MS);
