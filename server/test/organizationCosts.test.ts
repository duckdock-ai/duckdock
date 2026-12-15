import { afterAll, expect, test } from 'bun:test';
import { createConnection, deleteConnection } from '../src/db.js';
import { connectionCosts, connectionUpdate } from '../src/agents/connectionCommands.js';
import { publicConnections, seal } from '../src/agents/connections.js';
import { run, type Actor } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';

const operator: Actor = { kind: 'operator' };
const ADMIN = 'admin-key-for-costs';
const MODEL_KEY = 'project-key-for-models';
const seen: { auth: string | null; query: URLSearchParams }[] = [];
const bucket = (start: number, values: number[]) => ({ object: 'bucket', start_time: start, end_time: start + 86_400, results: values.map((value) => ({ object: 'organization.costs.result', amount: { value, currency: 'usd' }, line_item: null, project_id: null })) });
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch(request) {
    const url = new URL(request.url);
    seen.push({ auth: request.headers.get('authorization'), query: url.searchParams });
    if (request.headers.get('authorization') !== `Bearer ${ADMIN}`) return Response.json({ error: { message: 'Incorrect API key provided', type: 'invalid_request_error' } }, { status: 401 });
    if (url.searchParams.get('page') === 'next') return Response.json({ object: 'page', data: [bucket(200, [0.5])], has_more: false, next_page: null });
    return Response.json({ object: 'page', data: [bucket(100, [1.25, 0.25]), bucket(186_500, [])], has_more: true, next_page: 'next' });
  },
});
const before = process.env.OPENAI_BASE_URL;
process.env.OPENAI_BASE_URL = `http://127.0.0.1:${server.port}/v1`;
afterAll(() => {
  server.stop(true);
  if (before === undefined) delete process.env.OPENAI_BASE_URL; else process.env.OPENAI_BASE_URL = before;
});

const openai = () => createConnection({ name: 'OpenAI', runtime: 'codex', provider: 'chatgpt', auth: 'api_key', secret: seal(MODEL_KEY) });

test('with an Admin key the row reads what the organization spent at OpenAI this month, over every page', async () => {
  const c = openai();
  try {
    run(connectionUpdate, { id: c.id, admin_secret: ADMIN }, operator);
    const costs = await run(connectionCosts, { id: c.id }, operator);
    expect(costs).toEqual({ failed: false, detail: '', total: 2, since: new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime() });
    expect(seen.at(-2)?.auth).toBe(`Bearer ${ADMIN}`);
    expect(seen.at(-2)?.query.get('start_time')).toBe(String(Math.floor(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1) / 1000)));
    expect(seen.at(-2)?.query.get('bucket_width')).toBe('1d');
  } finally {
    deleteConnection(c.id);
  }
});

test('the Admin key never leaves the server and is kept apart from the model key', () => {
  const c = openai();
  try {
    run(connectionUpdate, { id: c.id, admin_secret: ADMIN }, operator);
    const shown = publicConnections().find((one) => one.id === c.id);
    expect(shown?.has_admin_secret).toBe(true);
    expect(JSON.stringify(shown)).not.toContain('"admin_secret"');
    expect(JSON.stringify(shown)).not.toContain(ADMIN);
    expect(shown?.has_secret).toBe(true);
    run(connectionUpdate, { id: c.id, admin_secret: null }, operator);
    expect(publicConnections().find((one) => one.id === c.id)?.has_admin_secret).toBe(false);
  } finally {
    deleteConnection(c.id);
  }
});

test('a rejected Admin key is reported as a failed read, not a broken connection', async () => {
  const c = openai();
  try {
    run(connectionUpdate, { id: c.id, admin_secret: 'wrong' }, operator);
    const costs = await run(connectionCosts, { id: c.id }, operator);
    expect(costs.failed).toBe(true);
    expect(costs.detail).toContain('401');
    expect(publicConnections().find((one) => one.id === c.id)?.ok).toBe(0);
  } finally {
    deleteConnection(c.id);
  }
});

test('a connection without an Admin key reads nothing at the provider', async () => {
  const c = openai();
  const asked = seen.length;
  try {
    expect(await run(connectionCosts, { id: c.id }, operator)).toEqual({ failed: false, detail: '', total: null, since: null });
    expect(seen.length).toBe(asked);
  } finally {
    deleteConnection(c.id);
  }
});

test('only a connection whose provider reports organization costs takes an Admin key', () => {
  const other = createConnection({ name: 'Own server', runtime: 'claude-code', auth: 'endpoint', base_url: 'http://127.0.0.1:9', models: 'm' });
  try {
    expect(() => run(connectionUpdate, { id: other.id, admin_secret: ADMIN }, operator)).toThrow(m().adminKeyNotHere);
  } finally {
    deleteConnection(other.id);
  }
});
