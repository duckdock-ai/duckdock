import { expect, test } from 'bun:test';
import { findServer } from '../src/agents/serverKinds.js';
import { fakeModel, json, type Reply } from './fakeModel.js';

const route = (routes: Record<string, Reply>): Reply => (request) => (routes[new URL(request.url).pathname] ?? json(404, { error: 'not found' }))(request);
const NOT_LISTENING = 'http://127.0.0.1:9';

test('one address is enough: Ollama, LM Studio, llama.cpp and an OpenAI-compatible server are told apart, and /v1 is added where they answer', async () => {
  const ollama = fakeModel([], route({ '/api/tags': json(200, { models: [{ name: 'qwen3:8b' }] }) }));
  expect(await findServer(ollama.url, '')).toEqual({ found: true, kind: 'ollama', base_url: `${ollama.url}/v1`, runtime: 'duckdock', models: ['qwen3:8b'], added_v1: true });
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
  expect(await findServer(anthropic.url, 'k')).toEqual({ found: true, kind: 'anthropic', base_url: anthropic.url, runtime: 'claude-code', models: ['claude-x'], added_v1: false });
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
