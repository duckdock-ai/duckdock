import { afterAll, beforeEach, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent, createConnection, deleteAgent, deleteConnection, getConnection, listConnections } from '../src/db.js';
import { placeLead } from '../src/chat/leadSetup.js';
import { askModelSpent } from '../src/agents/ask.js';
import { placeAgent, seal } from '../src/agents/connections.js';
import { codex } from '../src/agents/adapters/codex.js';
import { connectionCheck, providerList } from '../src/agents/connectionCommands.js';
import { setupRead } from '../src/admin/setup.js';
import { run, type Actor } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { fakeModel, type FakeModel, type Reply } from './kit/model.js';

const operator: Actor = { kind: 'operator' };
const GOOD_KEY = 'good-key';
const QUICK_MS = 15_000;

const brokenPrograms = mkdtempSync(join(tmpdir(), 'broken-programs-'));
const leftoverCodex = join(brokenPrograms, 'codex');
writeFileSync(leftoverCodex, `#!/bin/sh\necho "Error: spawn /usr/lib/node_modules/@openai/codex/vendor/codex/codex ENOENT { spawnargs: [ '$1' ] }" >&2\nexit 1\n`);
chmodSync(leftoverCodex, 0o755);
const machinePath = process.env.PATH ?? '';
process.env.PATH = `${brokenPrograms}:${machinePath}`;

const fakes: FakeModel[] = [];
const keyOf = (request: Request) => request.headers.get('x-api-key') ?? (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
const unauthorized = () => Response.json({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }, { status: 401 });
const openaiServer: Reply = (request) => {
  if (keyOf(request) !== GOOD_KEY) return Response.json({ error: { message: 'Incorrect API key provided', type: 'invalid_request_error', code: 'invalid_api_key' } }, { status: 401 });
  const path = new URL(request.url).pathname;
  if (path.endsWith('/models')) return Response.json({ object: 'list', data: [{ id: 'gpt-test', object: 'model' }] });
  if (path.endsWith('/responses')) return Response.json({ id: 'r', object: 'response', status: 'completed', output: [{ type: 'message', id: 'm', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'OK', annotations: [] }] }], usage: { input_tokens: 5, output_tokens: 1, total_tokens: 6 } });
  return new Response('here');
};
const started = (reply: Reply) => { const fake = fakeModel([], reply); fakes.push(fake); return fake; };
const check = (id: string) => run(connectionCheck, { id }, operator);

beforeEach(() => { for (const c of listConnections()) deleteConnection(c.id); });
afterAll(() => { process.env.PATH = machinePath; for (const fake of fakes) fake.stop(); });

test('a sign-in through a provider program that does not run fails as not installed, in plain words', async () => {
  expect(await codex.available()).toBe(false);
  const { id } = createConnection({ name: 'ChatGPT', runtime: 'codex', provider: 'chatgpt', auth: 'local' });
  const checked = await check(id);
  expect(checked.ok).toBe(false);
  expect(checked.reason).toBe('missing');
  expect(checked.detail).toBe(m().programMissing('Codex', 'npm i -g @openai/codex'));
});

test('the model providers list says the program is not installed instead of offering its sign-in', async () => {
  const providers = await run(providerList, {}, operator);
  expect(providers.find((p) => p.id === 'chatgpt')?.account?.installed).toBe(false);
});

test('a wrong key on an Anthropic-compatible address is rejected at once, not after a long wait', async () => {
  const server = started((request) => (keyOf(request) === GOOD_KEY ? new Response('here') : unauthorized()));
  const { id } = createConnection({ name: 'Own', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: server.url, models: 'fake-model', secret: seal('wrong-key') });
  const checked = await check(id);
  expect(checked.reason).toBe('rejected');
  expect(server.seen.some((s) => s.path.endsWith('/messages'))).toBe(true);
}, QUICK_MS);

test('an OpenAI key works without Codex: the check passes, and the lead and a default agent run through it on DuckDock\'s runtime', async () => {
  const server = started(openaiServer);
  process.env.OPENAI_BASE_URL = `${server.url}/v1`;
  const { id } = createConnection({ name: 'OpenAI', runtime: 'codex', provider: 'chatgpt', auth: 'api_key', secret: seal(GOOD_KEY) });
  const agent = createAgent({ name: 'Coder' });
  try {
    const checked = await check(id);
    expect({ ok: checked.ok, reason: checked.reason }).toEqual({ ok: true, reason: '' });
    expect(getConnection(id)?.secret).not.toContain(GOOD_KEY);
    const status = await run(setupRead, {}, operator);
    expect(status.steps.find((step) => step.id === 'agent')?.hint).toBe('');
    const lead = await placeLead();
    expect({ connection: lead.connection.id, runtime: lead.runtime.id, model: lead.model }).toEqual({ connection: id, runtime: 'duckdock', model: 'gpt-test' });
    const told = await askModelSpent({ system: 'Answer briefly.', prompt: 'Say OK.' });
    expect({ text: told.text, connection: told.connection.id, runtime: told.runtime }).toEqual({ text: 'OK', connection: id, runtime: 'duckdock' });
    const place = await placeAgent(agent);
    expect({ connection: place.connection.id, runtime: place.runtime, model: place.model }).toEqual({ connection: id, runtime: 'duckdock', model: 'gpt-test' });
  } finally {
    delete process.env.OPENAI_BASE_URL;
    deleteAgent(agent.id);
  }
}, QUICK_MS);

test('a wrong OpenAI key is rejected without Codex', async () => {
  const server = started(openaiServer);
  process.env.OPENAI_BASE_URL = `${server.url}/v1`;
  const { id } = createConnection({ name: 'OpenAI', runtime: 'codex', provider: 'chatgpt', auth: 'api_key', secret: seal('wrong-key') });
  try {
    expect((await check(id)).reason).toBe('rejected');
  } finally {
    delete process.env.OPENAI_BASE_URL;
  }
}, QUICK_MS);

test('an agent keeps its own runtime when a working connection serves it', async () => {
  const server = started((request) => (keyOf(request) === GOOD_KEY ? new Response('here') : unauthorized()));
  const { id } = createConnection({ name: 'Own', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: server.url, models: 'fake-model', secret: seal(GOOD_KEY) });
  const agent = createAgent({ name: 'Coder', model: 'fake-model' });
  try {
    const { setConnection } = await import('../src/db.js');
    setConnection(id, { ok: 1, checked: Date.now() });
    const place = await placeAgent(agent);
    expect({ connection: place.connection.id, runtime: place.runtime, model: place.model }).toEqual({ connection: id, runtime: 'claude-code', model: 'fake-model' });
  } finally {
    deleteAgent(agent.id);
  }
});

test('the model chosen for an agent reaches its run when the agent leaves the runtime and the account on their defaults', async () => {
  const server = started((request) => (keyOf(request) === GOOD_KEY ? new Response('here') : unauthorized()));
  const { id } = createConnection({ name: 'Own', runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: server.url, models: 'fake-model,chosen-model', secret: seal(GOOD_KEY) });
  const agent = createAgent({ name: 'Coder', runtime: '', model: 'chosen-model' });
  try {
    const { setConnection } = await import('../src/db.js');
    setConnection(id, { ok: 1, checked: Date.now() });
    const place = await placeAgent(agent);
    expect({ connection: place.connection.id, model: place.model }).toEqual({ connection: id, model: 'chosen-model' });
  } finally {
    deleteAgent(agent.id);
  }
});
