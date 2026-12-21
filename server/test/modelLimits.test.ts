import { expect, test } from 'bun:test';
import { catalogFromModelsDev, catalogModel, providerAt } from '../src/agents/modelCatalog.js';
import { DEFAULT_WINDOW_TOKENS, OUTPUT_TOKENS_CAP, OUTPUT_SHARE_OF_WINDOW, llamaServerWindow, modelProfile, outputFor } from '../src/agents/modelLimits.js';
import { fakeModel, json, type Reply } from './fakeModel.js';

const OLLAMA_SET = 32_768;
const OLLAMA_TRAINED = 131_072;
const OLLAMA_RUNNING = 65_536;
const LMSTUDIO_LOADED = 24_000;
const LMSTUDIO_MAX = 128_000;
const OWN_WINDOW = 400_000;
const OWN_OUTPUT = 64_000;

const route = (routes: Record<string, Reply>): Reply => (request) => (routes[new URL(request.url).pathname] ?? json(404, { error: 'not found' }))(request);

test('an Ollama model is measured by the context it runs with, then its Modelfile, then its training', async () => {
  const show = json(200, { parameters: `temperature 0.7\nnum_ctx ${OLLAMA_SET}`, model_info: { 'qwen3.context_length': OLLAMA_TRAINED }, capabilities: ['completion', 'tools', 'thinking'] });
  const ollama = fakeModel([], route({ '/api/show': show, '/api/ps': json(200, { models: [] }) }));
  const set = await modelProfile({ baseUrl: ollama.url }, 'qwen3:8b');
  expect(set.window).toBe(OLLAMA_SET);
  expect(set.reasoning).toEqual({ toggle: true });
  ollama.stop();
  const running = fakeModel([], route({ '/api/show': show, '/api/ps': json(200, { models: [{ name: 'qwen3:14b', model: 'qwen3:14b', context_length: OLLAMA_RUNNING }] }) }));
  expect((await modelProfile({ baseUrl: `${running.url}/v1` }, 'qwen3:14b')).window).toBe(OLLAMA_RUNNING);
  running.stop();
});

test('an Ollama model that is not loaded yet is measured again on the next run', async () => {
  const trained = json(200, { model_info: { 'llama.context_length': OLLAMA_TRAINED }, capabilities: ['completion'] });
  const ollama = fakeModel([], route({ '/api/show': trained, '/api/ps': json(200, { models: [] }) }));
  const first = await modelProfile({ baseUrl: ollama.url }, 'llama3:8b');
  expect(first.window).toBe(OLLAMA_TRAINED);
  expect(first.reasoning).toBeNull();
  await modelProfile({ baseUrl: ollama.url }, 'llama3:8b');
  expect(ollama.seen.filter((s) => s.path === '/api/show').length).toBe(2);
  ollama.stop();
});

test('an LM Studio model is measured by its loaded context, or by its maximum when not loaded', async () => {
  const lmstudio = fakeModel([], route({ '/api/v1/models': json(200, { models: [
    { key: 'qwen/qwen3-coder', max_context_length: LMSTUDIO_MAX, loaded_instances: [{ config: { context_length: LMSTUDIO_LOADED } }] },
    { key: 'google/gemma-3', max_context_length: LMSTUDIO_MAX, loaded_instances: [] },
  ] }) }));
  expect((await modelProfile({ baseUrl: lmstudio.url }, 'qwen/qwen3-coder')).window).toBe(LMSTUDIO_LOADED);
  expect((await modelProfile({ baseUrl: lmstudio.url }, 'google/gemma-3')).window).toBe(LMSTUDIO_MAX);
  lmstudio.stop();
});

test('a cloud model comes from the bundled catalog, the provider API wins over it, and an unknown one gets the default', async () => {
  expect(providerAt('https://openrouter.ai/api')).toBe('openrouter');
  expect(providerAt('https://api.anthropic.com')).toBe('anthropic');
  expect(providerAt('http://localhost:11434')).toBeNull();
  const listed = catalogModel('anthropic', 'claude-opus-4-6');
  expect(listed?.context).toBeGreaterThan(0);
  const fromCatalog = await modelProfile({ baseUrl: 'https://api.anthropic.com' }, 'claude-opus-4-6');
  expect(fromCatalog.window).toBe(listed?.context ?? 0);
  const asked = await modelProfile({ baseUrl: 'https://api.anthropic.com/', own: async () => ({ window: OWN_WINDOW, output: OWN_OUTPUT }) }, 'claude-opus-4-6');
  expect(asked).toMatchObject({ window: OWN_WINDOW, output: OUTPUT_TOKENS_CAP, provider: 'anthropic' });
  const unknown = await modelProfile({ baseUrl: 'https://api.deepseek.com/anthropic' }, 'no-such-model');
  expect(unknown.window).toBe(DEFAULT_WINDOW_TOKENS);
});

test('the output never takes more than its share of a small window', () => {
  const small = 8192;
  expect(outputFor(small, null)).toBe(Math.floor(small * OUTPUT_SHARE_OF_WINDOW));
  expect(outputFor(DEFAULT_WINDOW_TOKENS * 10, null)).toBeLessThanOrEqual(OUTPUT_TOKENS_CAP);
});

test('the catalog keeps windows and reasoning controls from models.dev and finds a routed model by its own name', () => {
  const catalog = catalogFromModelsDev(JSON.stringify({
    anthropic: { models: { 'claude-x-1': { reasoning: true, reasoning_options: [{ type: 'effort', values: ['none', 'low', 'high'] }, { type: 'budget_tokens', min: 1024 }], limit: { context: 200_000, output: 64_000 } } } },
    openai: { models: { 'gpt-plain': { reasoning: false, limit: { context: 1_000_000, output: 32_000 } } } },
    elsewhere: { models: { skipped: { reasoning: false } } },
  }));
  expect(catalog).toEqual({
    anthropic: { 'claude-x-1': { context: 200_000, output: 64_000, reasoning: { efforts: ['low', 'high'], budget: true } } },
    openai: { 'gpt-plain': { context: 1_000_000, output: 32_000, reasoning: null } },
  });
  expect(catalogModel('openrouter', 'anthropic/claude-x-1', catalog)?.context).toBe(200_000);
});

const LLAMA_LOADED = 98_304;
const LLAMA_PLANNED = 147_456;

test('a local llama.cpp engine tells the window it granted, loaded or not, and only to its key', async () => {
  const guarded = (reply: Reply): Reply => (request) => (request.headers.get('authorization') === 'Bearer local-key' ? reply(request) : json(401, { error: 'key' })(request));
  const loaded = fakeModel([], route({ '/props': guarded(json(200, { default_generation_settings: { n_ctx: LLAMA_LOADED } })) }));
  expect(await llamaServerWindow(`${loaded.url}/v1`, 'local-key', 'qwen3.5-9b')).toEqual({ window: LLAMA_LOADED, output: null });
  expect(await llamaServerWindow(`${loaded.url}/v1`, 'wrong', 'qwen3.5-9b')).toBeNull();
  loaded.stop();
  const unloaded = fakeModel([], route({ '/props': json(400, { error: 'model is not loaded' }), '/models': guarded(json(200, { data: [{ id: 'qwen3.5-9b', status: { value: 'unloaded', args: ['--ctx-size', String(LLAMA_PLANNED)] } }] })) }));
  expect(await llamaServerWindow(`${unloaded.url}/v1`, 'local-key', 'qwen3.5-9b')).toEqual({ window: LLAMA_PLANNED, output: null });
  unloaded.stop();
});
