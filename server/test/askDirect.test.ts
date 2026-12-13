import { expect, test } from 'bun:test';
import { directApiOf } from '../src/agents/directApi.js';
import { anthropicApi } from '../src/agents/anthropicApi.js';
import { openaiApi, chatModel } from '../src/agents/openaiApi.js';
import { seal } from '../src/agents/connections.js';

const KEY = seal('k');

test('a one-shot call goes through the SDK of the connection runtime only when that SDK can reach it', () => {
  expect(directApiOf({ runtime: 'claude-code', auth: 'api_key', secret: KEY, base_url: '' })).toBe(anthropicApi);
  expect(directApiOf({ runtime: 'claude-code', auth: 'endpoint', secret: '', base_url: 'http://localhost:11434' })).toBe(anthropicApi);
  expect(directApiOf({ runtime: 'codex', auth: 'api_key', secret: KEY, base_url: '' })).toBe(openaiApi);
  expect(directApiOf({ runtime: 'claude-code', auth: 'token', secret: KEY, base_url: '' })).toBeNull();
  expect(directApiOf({ runtime: 'claude-code', auth: 'local', secret: '', base_url: '' })).toBeNull();
  expect(directApiOf({ runtime: 'codex', auth: 'local', secret: '', base_url: '' })).toBeNull();
  expect(directApiOf(undefined)).toBeNull();
});

test('the OpenAI list keeps the models that can talk, as n8n filters it', () => {
  expect(['gpt-5.5', 'o4-mini', 'text-embedding-3-large', 'whisper-1', 'gpt-image-2', 'gpt-4o-realtime-preview', 'dall-e-3', 'gpt-3.5-turbo-instruct'].filter(chatModel)).toEqual(['gpt-5.5', 'o4-mini']);
});
