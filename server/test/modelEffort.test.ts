import { expect, test } from 'bun:test';
import { ANSWER_RESERVE_TOKENS, THINKING_BUDGET_TOKENS, UNKNOWN_SHAPE, anthropicThinking, effortWithin, openaiEffort, type ModelShape } from '../src/agents/modelEffort.js';
import { openaiRequest } from '../src/agents/openaiTurn.js';
import { modelProfile } from '../src/agents/modelLimits.js';
import { fakeModel, json, turnRequest } from './fakeModel.js';

const OUTPUT = 32_000;
const SMALL_OUTPUT = 4_500;
const anthropic: ModelShape = { provider: 'anthropic', reasoning: undefined };

test('a current Claude model thinks adaptively with the effort it accepts', () => {
  expect(anthropicThinking('claude-opus-5-5', 'xhigh', OUTPUT, anthropic)).toEqual({ thinking: { type: 'adaptive' }, output_config: { effort: 'xhigh' } });
  expect(anthropicThinking('claude-sonnet-4-6', 'xhigh', OUTPUT, anthropic)).toEqual({ thinking: { type: 'adaptive' }, output_config: { effort: 'max' } });
  expect(anthropicThinking('claude-opus-4-6', 'xhigh', OUTPUT, { provider: 'anthropic', reasoning: { efforts: ['low', 'medium', 'high', 'max'] } }).output_config).toEqual({ effort: 'max' });
  expect(anthropicThinking('anthropic/claude-sonnet-4.6', 'low', OUTPUT, { provider: 'openrouter', reasoning: undefined }).thinking).toEqual({ type: 'adaptive' });
});

test('an older Claude model gets a thinking budget inside its output, and the oldest get none', () => {
  expect(anthropicThinking('claude-sonnet-4-5-20250929', 'high', OUTPUT, anthropic)).toEqual({ thinking: { type: 'enabled', budget_tokens: THINKING_BUDGET_TOKENS.high } });
  expect(anthropicThinking('claude-opus-4-20250514', 'max', OUTPUT, anthropic)).toEqual({ thinking: { type: 'enabled', budget_tokens: OUTPUT - ANSWER_RESERVE_TOKENS } });
  expect(anthropicThinking('claude-opus-4-5', 'max', OUTPUT, anthropic).output_config).toEqual({ effort: 'high' });
  expect(anthropicThinking('claude-3-7-sonnet-latest', 'low', SMALL_OUTPUT, anthropic)).toEqual({});
  expect(anthropicThinking('claude-3-5-haiku-20241022', 'high', OUTPUT, anthropic)).toEqual({});
});

test('another model thinks only when it is known to reason, and says the effort only where the provider reads it', () => {
  expect(anthropicThinking('llama3:8b', 'high', OUTPUT, UNKNOWN_SHAPE)).toEqual({});
  expect(anthropicThinking('qwen3:8b', 'high', OUTPUT, { provider: null, reasoning: { toggle: true } })).toEqual({ thinking: { type: 'enabled', budget_tokens: THINKING_BUDGET_TOKENS.high } });
  expect(anthropicThinking('deepseek-v4-pro', 'medium', OUTPUT, { provider: 'deepseek', reasoning: { efforts: ['low', 'high', 'max'], toggle: true } })).toEqual({ thinking: { type: 'enabled', budget_tokens: THINKING_BUDGET_TOKENS.medium } });
  expect(anthropicThinking('glm-5.2', 'medium', OUTPUT, { provider: 'zai', reasoning: { efforts: ['high', 'max'] } }).output_config).toEqual({ effort: 'high' });
  expect(anthropicThinking('qwen/qwen3-coder', 'high', OUTPUT, { provider: 'openrouter', reasoning: null })).toEqual({});
  expect(anthropicThinking('claude-opus-5-5', undefined, OUTPUT, anthropic)).toEqual({});
});

test('an OpenAI model gets the reasoning effort only when it reasons, clamped to the levels it has', () => {
  expect(openaiEffort('gpt-4.1', 'high', { provider: 'openai', reasoning: null })).toBeNull();
  expect(openaiEffort('gpt-4o', 'high', { provider: 'openai', reasoning: undefined })).toBeNull();
  expect(openaiEffort('gpt-5.5', 'max', { provider: 'openai', reasoning: { efforts: ['low', 'medium', 'high', 'xhigh'] } })).toBe('xhigh');
  expect(openaiEffort('gpt-5-mini', 'max', { provider: 'openai', reasoning: undefined })).toBe('high');
  expect(openaiRequest({ ...turnRequest(), model: 'gpt-4.1', effort: 'high' }, OUTPUT, { provider: 'openai', reasoning: null }).reasoning).toBeUndefined();
});

test('an effort the model lacks becomes the nearest stronger one it has, else its strongest', () => {
  expect(effortWithin('medium', ['low', 'high', 'max'])).toBe('high');
  expect(effortWithin('max', ['low', 'medium', 'high'])).toBe('high');
  expect(effortWithin('low', [])).toBeNull();
});

test('an Ollama model that can think is asked to think through the profile of the port', async () => {
  const ollama = fakeModel([], (request) => (new URL(request.url).pathname === '/api/show' ? json(200, { parameters: 'num_ctx 32768', capabilities: ['completion', 'thinking'] })(request) : Response.json({ models: [] })));
  const shape = await modelProfile({ baseUrl: ollama.url }, 'deepseek-r1:8b');
  expect(anthropicThinking('deepseek-r1:8b', 'low', OUTPUT, shape)).toEqual({ thinking: { type: 'enabled', budget_tokens: THINKING_BUDGET_TOKENS.low } });
  ollama.stop();
});
