import { expect, test } from 'bun:test';
import type { Usage as SdkUsage } from '@anthropic-ai/sdk/resources/messages';
import { anthropicRequest, anthropicUsage } from '../src/agents/anthropicTurn.js';
import { openaiRequest } from '../src/agents/openaiTurn.js';
import { PERSON_WAIT_CACHE_TTL, type Message, type TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import { turnRequest } from './fakeModel.js';

const OUTPUT = 1000;
const WRITTEN = 500;
const WRITTEN_HOUR = 300;
const conversation: Message[] = [
  { role: 'user', parts: [{ type: 'text', text: 'fix it' }] },
  { role: 'assistant', parts: [{ type: 'tool_call', id: 'c1', name: 'Read', input: { file_path: 'a.ts' } }] },
  { role: 'user', parts: [{ type: 'tool_result', id: 'c1', text: 'body', isError: false, pictures: [] }] },
  { role: 'assistant', parts: [{ type: 'tool_call', id: 'c2', name: 'Read', input: { file_path: 'b.ts' } }] },
  { role: 'user', parts: [{ type: 'tool_result', id: 'c2', text: 'more', isError: false, pictures: [] }] },
];
const withTools = (over: Partial<TurnRequest> = {}): TurnRequest => ({ ...turnRequest(conversation), tools: [{ name: 'Read', description: 'read', inputSchema: { type: 'object', properties: {} } }], ...over });
const marks = (body: unknown): unknown[] => JSON.stringify(body).match(/"cache_control":\{[^}]*\}/g) ?? [];

test('an Anthropic request marks the system, the tools, the last turn and the turn before it', () => {
  const body = anthropicRequest(withTools(), OUTPUT);
  expect(marks(body).length).toBe(4);
  expect(JSON.stringify(body.messages[2])).toContain('cache_control');
  expect(JSON.stringify(body.messages[4])).toContain('cache_control');
  expect(JSON.stringify(body.messages[0])).not.toContain('cache_control');
});

test('a session that waits on a person keeps its cache for an hour on Anthropic, and five minutes elsewhere', () => {
  const hour = anthropicRequest(withTools({ cacheTtl: PERSON_WAIT_CACHE_TTL }), OUTPUT, { provider: 'anthropic', reasoning: undefined });
  expect(marks(hour).every((mark) => String(mark).includes('"ttl":"1h"'))).toBe(true);
  const routed = anthropicRequest(withTools({ cacheTtl: PERSON_WAIT_CACHE_TTL }), OUTPUT, { provider: 'openrouter', reasoning: undefined });
  expect(marks(routed).some((mark) => String(mark).includes('ttl'))).toBe(false);
});

test('the hour-long part of a cache write is recorded when Anthropic reports it', () => {
  const usage: SdkUsage = { cache_creation: { ephemeral_1h_input_tokens: WRITTEN_HOUR, ephemeral_5m_input_tokens: WRITTEN - WRITTEN_HOUR }, cache_creation_input_tokens: WRITTEN, cache_read_input_tokens: 0, inference_geo: null, input_tokens: 1, output_tokens: 1, output_tokens_details: null, server_tool_use: null, service_tier: null, speed: null };
  expect(anthropicUsage(usage)).toMatchObject({ cacheWrite: WRITTEN, cacheWriteHour: WRITTEN_HOUR });
});

test('an OpenAI request keys its prompt cache by the session', () => {
  expect(openaiRequest({ ...turnRequest(), sessionId: 'session-1' }, OUTPUT).prompt_cache_key).toBe('session-1');
  expect(openaiRequest(turnRequest(), OUTPUT).prompt_cache_key).toBeUndefined();
});
