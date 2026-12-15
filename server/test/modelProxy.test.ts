import { afterAll, expect, test } from 'bun:test';
import { Hono } from 'hono';
import { seal } from '../src/agents/connections.js';
import { createConnection, deleteConnection, setConnection, type Connection } from '../src/db.js';
import { KeyStaysOut, lendModel, MODEL_PROXY_PATH, modelProxy } from '../src/places/modelProxy.js';
import { serverPort } from '../src/platform/http.js';

const REAL_KEY = 'sk-real-key-of-the-company';
const seen: { path: string; auth: string | null; key: string | null }[] = [];
const upstream = Bun.serve({
  hostname: '127.0.0.1', port: 0,
  fetch: (request) => {
    seen.push({ path: new URL(request.url).pathname, auth: request.headers.get('authorization'), key: request.headers.get('x-api-key') });
    return Response.json({ id: 'msg', type: 'message', content: [] });
  },
});
const made: Connection[] = [];
const connection = (fields: Parameters<typeof createConnection>[0]): Connection => { const one = createConnection(fields); made.push(one); return one; };
afterAll(() => { void upstream.stop(true); for (const one of made) deleteConnection(one.id); });
const app = new Hono();
app.all(`${MODEL_PROXY_PATH}/:token/*`, modelProxy);

const endpoint = connection({ name: 'Own endpoint', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: `http://127.0.0.1:${upstream.port}`, models: 'fake' });
setConnection(endpoint.id, { secret: seal(REAL_KEY) });
const pathOf = (base: string) => new URL(base).pathname;

test('the proxy adds the connection key and what the run gets holds only its own token', async () => {
  const lent = lendModel({ ...endpoint, secret: seal(REAL_KEY) }, 'claude-code');
  expect(JSON.stringify(lent.env)).not.toContain(REAL_KEY);
  expect(lent.env.ANTHROPIC_BASE_URL).toStartWith(`http://127.0.0.1:${serverPort()}${MODEL_PROXY_PATH}/`);
  const token = lent.env.ANTHROPIC_AUTH_TOKEN ?? '';
  const answer = await app.request(`${pathOf(lent.env.ANTHROPIC_BASE_URL ?? '')}/v1/messages`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' });
  expect(answer.status).toBe(200);
  expect(seen.at(-1)).toEqual({ path: '/v1/messages', auth: `Bearer ${REAL_KEY}`, key: null });
  lent.revoke();
});

test('only the paths of the model API pass', async () => {
  const lent = lendModel({ ...endpoint, secret: seal(REAL_KEY) }, 'claude-code');
  const base = pathOf(lent.env.ANTHROPIC_BASE_URL ?? '');
  expect((await app.request(`${base}/v1/files`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(403);
  expect((await app.request(`${base}/../../api/state`)).status).not.toBe(200);
  lent.revoke();
});

test('the token stops working when the run ends', async () => {
  const lent = lendModel({ ...endpoint, secret: seal(REAL_KEY) }, 'claude-code');
  const base = pathOf(lent.env.ANTHROPIC_BASE_URL ?? '');
  lent.revoke();
  expect((await app.request(`${base}/v1/messages`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(401);
});

test('an API key connection gets the token as its key; a subscription sign-in cannot be lent', () => {
  const keyed = connection({ name: 'Anthropic key', runtime: 'claude-code', provider: 'anthropic', auth: 'api_key' });
  const claude = lendModel({ ...keyed, secret: seal(REAL_KEY) }, 'claude-code');
  expect(claude.env.ANTHROPIC_API_KEY).toHaveLength(64);
  expect(JSON.stringify(claude.env)).not.toContain(REAL_KEY);
  const codex = lendModel({ ...connection({ name: 'OpenAI key', runtime: 'codex', provider: 'openai', auth: 'api_key' }), secret: seal(REAL_KEY) }, 'codex');
  expect(codex.env.OPENAI_BASE_URL).toEndWith('/v1');
  expect(codex.env.OPENAI_API_KEY).toHaveLength(64);
  const subscription = connection({ name: 'Signed in', runtime: 'claude-code', provider: 'anthropic', auth: 'local' });
  expect(() => lendModel(subscription, 'claude-code')).toThrow(KeyStaysOut);
  claude.revoke();
  codex.revoke();
});
