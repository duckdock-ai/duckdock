import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { createAgent, createConnection, deleteAgent, deleteConnection, listAgents, listConnections, setConnection, type Connection } from '../src/db.js';
import { placeAgent } from '../src/agents/connections.js';
import { settingsSet } from '../src/admin/systemCommands.js';
import { run, type Actor } from '../src/platform/command.js';
import { fakeServer } from './kit/server.js';

const operator: Actor = { kind: 'operator' };
const NOWHERE = 'http://127.0.0.1:9';
const SMALL = 'qwen3:1.7b';
const LEAD_MODEL = 'qwen3.5-9b';
const OWN_MODEL = 'qwen3.5-27b';

const engine = fakeServer((request) => {
  if (new URL(request.url).pathname.endsWith('/models')) return Response.json({ object: 'list', data: [{ id: LEAD_MODEL, object: 'model', created: 0, owned_by: 'fake' }] });
  return Response.json({ id: 'c', object: 'chat.completion', created: 0, model: LEAD_MODEL, choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
});
afterAll(() => engine.stop());

const working = (name: string, models: string): Connection => {
  const made = createConnection({ name, runtime: 'claude-code', provider: 'custom', auth: 'endpoint', base_url: NOWHERE, models });
  setConnection(made.id, { ok: 1, checked: Date.now() });
  return made;
};
const leadOn = (connection: Connection, model: string) => run(settingsSet, { chat_connection: connection.id, chat_model: model }, operator);
const placeOf = async (agent: Parameters<typeof placeAgent>[0]) => { const placed = await placeAgent(agent); return { connection: placed.connection.name, model: placed.model }; };

beforeEach(() => {
  for (const c of listConnections()) deleteConnection(c.id);
  for (const a of listAgents()) deleteAgent(a.id);
});
afterEach(() => run(settingsSet, { chat_connection: '', chat_model: '' }, operator));

test('an agent with no connection and no model of its own runs on the lead connection and model, not on the one added first', async () => {
  working('Ollama', SMALL);
  const here = working('This computer', `${LEAD_MODEL},${OWN_MODEL}`);
  leadOn(here, LEAD_MODEL);
  const coder = createAgent({ name: 'Coder', runtime: '', model: '' });
  expect(await placeOf(coder)).toEqual({ connection: 'This computer', model: LEAD_MODEL });
});

test('an agent falls back to the connection added first when the lead connection does not work', async () => {
  working('Ollama', SMALL);
  const here = working('This computer', `${LEAD_MODEL},${OWN_MODEL}`);
  leadOn(here, LEAD_MODEL);
  setConnection(here.id, { ok: 0, checked: Date.now(), reason: 'unreachable', detail: 'nothing listens' });
  const coder = createAgent({ name: 'Coder', runtime: '', model: '' });
  expect(await placeOf(coder)).toEqual({ connection: 'Ollama', model: SMALL });
});

test('an agent keeps its own connection and its own model over the lead', async () => {
  const ollama = working('Ollama', SMALL);
  const here = working('This computer', `${LEAD_MODEL},${OWN_MODEL}`);
  leadOn(here, LEAD_MODEL);
  const ownConnection = createAgent({ name: 'Coder', runtime: '', model: '', connection_id: ollama.id });
  const ownModel = createAgent({ name: 'Reviewer', runtime: '', model: OWN_MODEL, connection_id: here.id });
  expect(await placeOf(ownConnection)).toEqual({ connection: 'Ollama', model: SMALL });
  expect(await placeOf(ownModel)).toEqual({ connection: 'This computer', model: OWN_MODEL });
});

test('an agent follows the lead to a connection that was never checked, once its check passes', async () => {
  working('Ollama', SMALL);
  const here = createConnection({ name: 'This computer', runtime: 'duckdock', provider: 'llama', auth: 'endpoint', base_url: `http://127.0.0.1:${engine.port}/v1`, models: LEAD_MODEL });
  leadOn(here, LEAD_MODEL);
  const coder = createAgent({ name: 'Coder', runtime: '', model: '' });
  expect(await placeOf(coder)).toEqual({ connection: 'This computer', model: LEAD_MODEL });
});
