import { expect, test } from 'bun:test';
import type { Message as SdkMessage, MessageStreamEvent } from '@anthropic-ai/sdk/resources/messages';
import { anthropicRequest, anthropicTurn, type AnthropicStreams } from '../src/agents/anthropicTurn.js';
import { openaiAnswer, openaiRequest } from '../src/agents/openaiTurn.js';
import type { Message, TurnEvent, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';

const OUTPUT = 1000;
const IN = 10;
const OUT = 7;
const CACHED = 3;
const history: Message[] = [
  { role: 'user', parts: [{ type: 'text', text: 'fix it' }] },
  { role: 'assistant', parts: [{ type: 'thinking', text: 'hm', signature: 's' }, { type: 'reasoning', id: 'r1', encrypted: 'e' }, { type: 'text', text: 'reading' }, { type: 'tool_call', id: 'c1', name: 'Read', input: { file_path: 'a.ts' } }] },
  { role: 'user', parts: [{ type: 'tool_result', id: 'c1', text: 'body', isError: false, pictures: [] }, { type: 'text', text: 'note' }] },
];
const request = (messages: Message[]): TurnRequest => ({ model: 'm', system: 'be good', tools: [{ name: 'Read', description: 'read', inputSchema: { type: 'object', properties: { file_path: { type: 'string' } }, required: ['file_path'] } }], messages, signal: new AbortController().signal });

test('an Anthropic request keeps thinking, drops the other provider reasoning and marks the cache on system, tools and the last block', () => {
  const body = anthropicRequest(request(history), OUTPUT);
  expect(body.max_tokens).toBe(OUTPUT);
  expect(JSON.stringify(body.system)).toContain('ephemeral');
  expect(body.tools?.at(-1)).toMatchObject({ name: 'Read', cache_control: { type: 'ephemeral' } });
  expect(body.messages[1]?.content).toEqual([{ type: 'thinking', thinking: 'hm', signature: 's' }, { type: 'text', text: 'reading' }, { type: 'tool_use', id: 'c1', name: 'Read', input: { file_path: 'a.ts' } }]);
  expect(body.messages[2]?.content).toEqual([{ type: 'tool_result', tool_use_id: 'c1', is_error: false, content: [{ type: 'text', text: 'body' }] }, { type: 'text', text: 'note', cache_control: { type: 'ephemeral' } }]);
  expect(body.thinking).toBeUndefined();
  expect(anthropicRequest({ ...request(history), model: 'claude-opus-4-6', effort: 'high' }, OUTPUT)).toMatchObject({ thinking: { type: 'adaptive' }, output_config: { effort: 'high' } });
  expect(anthropicRequest({ ...request(history), effort: 'high' }, OUTPUT).thinking).toBeUndefined();
});

test('an OpenAI request turns calls and results into items and keeps only its own reasoning', () => {
  const body = openaiRequest(request(history), OUTPUT);
  expect(body.instructions).toBe('be good');
  expect(body.store).toBe(false);
  expect(body.input).toEqual([
    { role: 'user', content: [{ type: 'input_text', text: 'fix it' }] },
    { type: 'reasoning', id: 'r1', encrypted_content: 'e', summary: [] },
    { role: 'assistant', content: 'reading' },
    { type: 'function_call', call_id: 'c1', name: 'Read', arguments: '{"file_path":"a.ts"}' },
    { type: 'function_call_output', call_id: 'c1', output: 'body' },
    { role: 'user', content: [{ type: 'input_text', text: 'note' }] },
  ]);
});

function sdkMessage(over: Partial<SdkMessage>): SdkMessage {
  return {
    id: 'msg', container: null, content: [], diagnostics: null, model: 'm', role: 'assistant', stop_details: null, stop_reason: 'end_turn', stop_sequence: null, type: 'message',
    usage: { cache_creation: null, cache_creation_input_tokens: 0, cache_read_input_tokens: CACHED, inference_geo: null, input_tokens: IN, output_tokens: OUT, output_tokens_details: null, server_tool_use: null, service_tier: null, speed: null },
    ...over,
  };
}
function fakeAnthropic(final: SdkMessage, events: MessageStreamEvent[] = []): AnthropicStreams {
  return { messages: { stream: () => ({ async *[Symbol.asyncIterator]() { yield* events; }, finalMessage: async () => final }) } };
}
async function answerOf(events: AsyncIterable<TurnEvent>) {
  for await (const ev of events) if (ev.kind === 'answer') return ev.answer;
  throw new Error('no answer');
}

test('an Anthropic answer becomes parts, a stop and usage with the cache counted in the input', async () => {
  const tools = await answerOf(anthropicTurn(fakeAnthropic(sdkMessage({ stop_reason: 'tool_use', content: [{ type: 'text', text: 'ok', citations: null }, { type: 'tool_use', id: 'c', name: 'Read', input: { file_path: 'x' }, caller: { type: 'direct' } }] })), request([]), OUTPUT));
  expect(tools.stop).toBe('tools');
  expect(tools.message.parts).toEqual([{ type: 'text', text: 'ok' }, { type: 'tool_call', id: 'c', name: 'Read', input: { file_path: 'x' } }]);
  expect(tools.usage).toEqual({ input: IN + CACHED, output: OUT, cacheRead: CACHED, cacheWrite: 0 });
  expect((await answerOf(anthropicTurn(fakeAnthropic(sdkMessage({ stop_reason: 'max_tokens' })), request([]), OUTPUT))).stop).toBe('length');
  const refused = await answerOf(anthropicTurn(fakeAnthropic(sdkMessage({ stop_reason: 'refusal', stop_details: { type: 'refusal', category: null, explanation: 'no' } })), request([]), OUTPUT));
  expect(refused).toMatchObject({ stop: 'refusal', refusal: 'no' });
});

test('an OpenAI answer reads function calls, reasoning, refusals and the cut by length', () => {
  const usage = { input_tokens: IN, output_tokens: OUT, total_tokens: IN + OUT, input_tokens_details: { cached_tokens: CACHED, cache_write_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } };
  const calls = openaiAnswer({ incomplete_details: null, usage, output: [
    { type: 'reasoning', id: 'r', summary: [], encrypted_content: 'enc' },
    { type: 'function_call', call_id: 'c', name: 'Read', arguments: '{"file_path":"x"}' },
  ] });
  expect(calls.stop).toBe('tools');
  expect(calls.message.parts).toEqual([{ type: 'reasoning', id: 'r', encrypted: 'enc' }, { type: 'tool_call', id: 'c', name: 'Read', input: { file_path: 'x' } }]);
  expect(calls.usage).toEqual({ input: IN, output: OUT, cacheRead: CACHED, cacheWrite: 0 });
  const refused = openaiAnswer({ incomplete_details: null, usage, output: [{ type: 'message', id: 'm', role: 'assistant', status: 'completed', content: [{ type: 'refusal', refusal: 'no' }] }] });
  expect(refused).toMatchObject({ stop: 'refusal', refusal: 'no' });
  expect(openaiAnswer({ incomplete_details: { reason: 'max_output_tokens' }, usage, output: [] }).stop).toBe('length');
});
