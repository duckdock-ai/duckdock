import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { z } from 'zod';
import { scriptedModel, type ScriptedModel } from './kit/model.js';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';
import { until } from './kit/wait.js';

const TEST_WITHIN_MS = 120_000;
const WAIT_MS = 60_000;
const TURNS = 20;
const HUGE_MESSAGES = 30;
const HUGE_CHARS = 150_000;
const SAID = 'Hello from the scripted agent.';
const idShape = z.object({ id: z.string() });
const tokenShape = z.object({ id: z.string(), token: z.string() });
const errorShape = z.object({ error: z.object({ message: z.string(), type: z.string(), code: z.string() }) });
const chunkShape = z.object({ object: z.literal('chat.completion.chunk'), choices: z.array(z.object({ delta: z.object({ content: z.string().optional() }), finish_reason: z.string().nullable() })) });
const wholeShape = z.object({ object: z.literal('chat.completion'), model: z.string(), choices: z.array(z.object({ message: z.object({ role: z.literal('assistant'), content: z.string() }), finish_reason: z.literal('stop') })) });
const chatShape = z.object({ messages: z.array(z.object({ role: z.string(), text: z.string() })), busy: z.boolean() });

let dock: Instance;
let model: ScriptedModel;
let repo = '';
let projectId = '';
let agentId = '';
let token = '';

beforeAll(async () => {
  model = scriptedModel(Array.from({ length: TURNS }, () => ({ text: SAID })));
  dock = await startInstance();
  repo = repository({ 'README.md': 'api\n' });
  projectId = (await dock.call('project.create', { repo_path: repo, name: 'Api' }, idShape)).id;
  await dock.call('project.update', { id: projectId, isolation: 'off' }, z.unknown());
  const connection = await dock.call('connection.create', { name: 'Scripted', runtime: 'duckdock', auth: 'endpoint', base_url: model.url, models: 'm' }, idShape);
  await dock.call('connection.check', { id: connection.id }, z.unknown());
  await dock.call('config.set', { key: 'chat_connection', value: connection.id }, z.unknown());
  await dock.call('config.set', { key: 'chat_model', value: 'm' }, z.unknown());
  agentId = (await dock.call('agent.create', { name: 'Scripted', about: 'Answers from a script.', runtime: 'duckdock', model: 'm', connection_id: connection.id, read_only: true }, idShape)).id;
  token = (await newToken('Editor')).token;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); model.stop(); rmSync(repo, { recursive: true, force: true }); });

const own = async (path: string, init: RequestInit = {}) => fetch(`${dock.url}/api${path}`, { ...init, headers: { 'x-duckdock-local': (await Bun.file(`${dock.home}/local.key`).text()).trim(), 'content-type': 'application/json' } });
const newToken = async (name: string) => tokenShape.parse(await (await own('/me/api-tokens', { method: 'POST', body: JSON.stringify({ name }) })).json());
const bearer = (value: string) => ({ authorization: `Bearer ${value}`, 'content-type': 'application/json' });
const ask = (body: object, value = token) => fetch(`${dock.url}/v1/chat/completions`, { method: 'POST', headers: bearer(value), body: JSON.stringify(body) });
const dataLines = async (response: Response) => (await response.text()).split('\n').filter((line) => line.startsWith('data: ')).map((line) => line.slice('data: '.length));
const settled = () => until(async () => { const chat = await dock.get(`/api/projects/${projectId}/chat`, chatShape); return chat.busy ? undefined : chat; }, WAIT_MS, 'the lead to finish');

describe('the OpenAI-compatible API', () => {
  test('the models need a token of a person; a revoked token is refused; the list never shows a token', async () => {
    expect((await fetch(`${dock.url}/v1/models`)).status).toBe(401);
    expect((await fetch(`${dock.url}/v1/models`, { headers: bearer('ddk_wrong') })).status).toBe(401);
    const listed = z.object({ object: z.literal('list'), data: z.array(z.object({ id: z.string(), object: z.literal('model') })) }).parse(await (await fetch(`${dock.url}/v1/models`, { headers: bearer(token) })).json());
    expect(listed.data.map((one) => one.id)).toEqual(expect.arrayContaining([`lead/${projectId}`, `agent/${projectId}/${agentId}`]));
    const spare = await newToken('Spare');
    expect((await fetch(`${dock.url}/v1/models`, { headers: bearer(spare.token) })).status).toBe(200);
    const mine = await (await own('/me/api-tokens')).text();
    expect(mine).toContain('Spare');
    expect(mine).not.toContain(spare.token);
    await own(`/me/api-tokens/${spare.id}`, { method: 'DELETE' });
    expect((await fetch(`${dock.url}/v1/models`, { headers: bearer(spare.token) })).status).toBe(401);
  }, TEST_WITHIN_MS);

  test('a caller cannot bring tools, and an unknown model is named in the error', async () => {
    const withTools = await ask({ model: `lead/${projectId}`, messages: [{ role: 'user', content: 'hi' }], tools: [{ type: 'function', function: { name: 'x' } }] });
    expect(withTools.status).toBe(400);
    expect(errorShape.parse(await withTools.json()).error.type).toBe('invalid_request_error');
    const unknown = await ask({ model: 'lead/nowhere', messages: [{ role: 'user', content: 'hi' }] });
    expect(unknown.status).toBe(404);
    expect(errorShape.parse(await unknown.json()).error.message).toContain('lead/nowhere');
    const huge = await fetch(`${dock.url}/v1/chat/completions`, { method: 'POST', headers: { ...bearer(token), connection: 'close' }, body: JSON.stringify({ model: `lead/${projectId}`, messages: Array.from({ length: HUGE_MESSAGES }, () => ({ role: 'user', content: 'x'.repeat(HUGE_CHARS) })) }) });
    expect(huge.status).toBe(413);
  }, TEST_WITHIN_MS);

  test('the lead agent answers whole through the chat, and the question stands in the chat as the person\'s', async () => {
    const answer = await ask({ model: `lead/${projectId}`, messages: [{ role: 'system', content: 'ignored' }, { role: 'user', content: 'What is on the board?' }] });
    expect(answer.status).toBe(200);
    const whole = wholeShape.parse(await answer.json());
    expect(whole.model).toBe(`lead/${projectId}`);
    expect(whole.choices[0]?.message.content).toContain(SAID);
    const chat = await settled();
    expect(chat.messages.map((one) => [one.role, one.text])).toEqual(expect.arrayContaining([['user', 'What is on the board?'], ['agent', SAID]]));
  }, TEST_WITHIN_MS);

  test('the lead agent answers streamed in chunks that end with DONE', async () => {
    const answer = await ask({ model: `lead/${projectId}`, stream: true, messages: [{ role: 'user', content: [{ type: 'text', text: 'And now?' }] }] });
    expect(answer.status).toBe(200);
    const lines = await dataLines(answer);
    expect(lines.at(-1)).toBe('[DONE]');
    const chunks = lines.slice(0, -1).map((line) => chunkShape.parse(JSON.parse(line)));
    expect(chunks.map((one) => one.choices[0]?.delta.content ?? '').join('')).toContain(SAID);
    expect(chunks.at(-1)?.choices[0]?.finish_reason).toBe('stop');
    await settled();
  }, TEST_WITHIN_MS);

  test('a named agent answers as a task, streamed', async () => {
    const answer = await ask({ model: `agent/${projectId}/Scripted`, stream: true, messages: [{ role: 'user', content: 'Say hello' }] });
    expect(answer.status).toBe(200);
    const lines = await dataLines(answer);
    expect(lines.at(-1)).toBe('[DONE]');
    const chunks = lines.slice(0, -1).map((line) => chunkShape.parse(JSON.parse(line)));
    expect(chunks.map((one) => one.choices[0]?.delta.content ?? '').join('')).toContain(SAID);
    const tasks = await dock.get('/api/state', z.object({ tasks: z.array(z.object({ title: z.string(), agent_id: z.string().nullable() })) }));
    expect(tasks.tasks.find((one) => one.title === 'Say hello')?.agent_id).toBe(agentId);
  }, TEST_WITHIN_MS);
});
