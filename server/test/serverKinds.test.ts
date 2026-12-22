import { expect, test } from 'bun:test';
import { findServer } from '../src/agents/serverKinds.js';
import { fakeModel, json, type Reply } from './kit/model.js';

const route = (routes: Record<string, Reply>): Reply => (request) => (routes[new URL(request.url).pathname] ?? json(404, { error: 'not found' }))(request);
const NOT_LISTENING = 'http://127.0.0.1:9';

test('one address is enough: Ollama, LM Studio, llama.cpp and an OpenAI-compatible server are told apart, and /v1 is added where they answer', async () => {
  const ollama = fakeModel([], route({ '/api/tags': json(200, { models: [{ name: 'qwen3:8b' }] }) }));
  expect(await findServer(ollama.url, '')).toEqual({ found: true, kind: 'ollama', base_url: `${ollama.url}/v1`, runtime: 'duckdock', models: ['qwen3:8b'], embedding: [], added_v1: true });
  ollama.stop();
  const lmstudio = fakeModel([], route({ '/api/v1/models': json(200, { models: [{ key: 'qwen/qwen3-coder' }] }) }));
  expect(await findServer(`${lmstudio.url}/v1`, '')).toMatchObject({ kind: 'lmstudio', base_url: `${lmstudio.url}/v1`, added_v1: false });
  lmstudio.stop();
  const llama = fakeModel([], route({ '/props': json(200, { build_info: 'b12969-74e7f44' }), '/v1/models': json(200, { data: [{ id: 'stories' }] }) }));
  expect(await findServer(llama.url, '')).toMatchObject({ kind: 'llamacpp', models: ['stories'] });
  llama.stop();
  const vllm = fakeModel([], route({ '/v1/models': json(200, { data: [{ id: 'Qwen/Qwen3-Coder-30B-A3B-Instruct' }] }) }));
  expect(await findServer(vllm.url, '')).toMatchObject({ kind: 'openai', runtime: 'duckdock', added_v1: true });
  vllm.stop();
});

test('an Anthropic-compatible server is found by its own headers and keeps its address without /v1', async () => {
  const anthropic = fakeModel([], route({ '/v1/models': (request) => (request.headers.get('x-api-key') === 'k' ? json(200, { data: [{ id: 'claude-x', type: 'model', display_name: 'X' }] }) : json(401, { error: 'key' }))(request) }));
  expect(await findServer(anthropic.url, 'k')).toEqual({ found: true, kind: 'anthropic', base_url: anthropic.url, runtime: 'claude-code', models: ['claude-x'], embedding: [], added_v1: false });
  anthropic.stop();
});

test('a server that wants a key, one without a model list and an address where nothing answers each say so', async () => {
  const locked = fakeModel([], () => new Response('no', { status: 401 }));
  expect(await findServer(locked.url, '')).toEqual({ found: false, reason: 'key' });
  locked.stop();
  const bare = fakeModel([], route({}));
  expect(await findServer(bare.url, '')).toEqual({ found: false, reason: 'no_models' });
  bare.stop();
  expect(await findServer(NOT_LISTENING, '')).toEqual({ found: false, reason: 'nothing' });
});

test('embedding models are told apart from chat models by what the server says of them, so they are not offered for chat', async () => {
  const asked = (): unknown => ollama.seen.at(-1)?.body;
  const embeds = (): boolean => { const body = asked(); return typeof body === 'object' && body !== null && 'model' in body && body.model === 'bge-m3:latest'; };
  const show: Reply = (request) => json(200, { capabilities: embeds() ? ['embedding'] : ['completion', 'tools'] })(request);
  const ollama = fakeModel([], route({ '/api/tags': json(200, { models: [{ name: 'qwen3:8b' }, { name: 'bge-m3:latest' }] }), '/api/show': show }));
  expect(await findServer(ollama.url, '')).toMatchObject({ kind: 'ollama', models: ['qwen3:8b'], embedding: ['bge-m3:latest'] });
  ollama.stop();
  const lmstudio = fakeModel([], route({ '/api/v1/models': json(200, { models: [{ key: 'qwen/qwen3-coder', type: 'llm' }, { key: 'text-embedding-nomic', type: 'embedding' }] }) }));
  expect(await findServer(lmstudio.url, '')).toMatchObject({ kind: 'lmstudio', models: ['qwen/qwen3-coder'], embedding: ['text-embedding-nomic'] });
  lmstudio.stop();
  const listed = fakeModel([], route({ '/v1/models': json(200, { data: [{ id: 'chat-a' }, { id: 'embed-b', type: 'embedding' }] }) }));
  expect(await findServer(listed.url, '')).toMatchObject({ kind: 'openai', models: ['chat-a'], embedding: ['embed-b'] });
  listed.stop();
});

test('a check that fails because the model only embeds says so instead of the raw error', async () => {
  const { failureOf } = await import('../src/agents/providers.shared.js');
  const { errorFailure } = await import('../src/agents/connections.js');
  const { ModelError } = await import('../src/agents/adapters/duckdock/transcript.js');
  expect(failureOf('400 "bge-m3:latest" does not support chat')).toBe('embedding');
  expect(errorFailure(new ModelError('400 "bge-m3:latest" does not support chat', 'invalid'))).toBe('embedding');
  expect(errorFailure(new ModelError('does not support chat', 'auth'))).toBe('rejected');
});
