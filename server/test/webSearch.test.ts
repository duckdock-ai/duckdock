import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { createConnection, deleteConnection } from '../src/db.js';
import { seal } from '../src/agents/connections.js';
import { searchOf } from '../src/agents/adapters/duckdock/runtime.js';
import { runLoop } from '../src/agents/adapters/duckdock/loop.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import { shownSearch, webSearchTool } from '../src/agents/adapters/duckdock/webSearch.js';
import type { Answer, ModelPort } from '../src/agents/adapters/duckdock/transcript.js';
import { anthropicSearch, feeTokens, openaiSearch, withFee } from '../src/agents/webSearch.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';
import { fakeModel, json } from './fakeModel.js';

const scratch = mkdtempSync(join(tmpdir(), 'duckdock-search-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const MODEL = 'claude-opus-5-5';
const TURN = { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 };
const SEARCH = { input: 3000, output: 50, cacheRead: 0, cacheWrite: 0 };

test('the DuckDock runtime offers WebSearch only on a connection whose provider searches', () => {
  const anthropic = createConnection({ name: 'a', runtime: 'claude-code', auth: 'api_key', secret: seal('k') });
  const openai = createConnection({ name: 'o', runtime: 'codex', auth: 'api_key', secret: seal('k') });
  const local = createConnection({ name: 'l', runtime: 'claude-code', auth: 'endpoint', base_url: 'http://localhost:11434', models: 'qwen3' });
  try {
    expect(searchOf(anthropic.id, MODEL)).not.toBeNull();
    expect(searchOf(openai.id, 'gpt-6')).not.toBeNull();
    expect(searchOf(local.id, 'qwen3')).toBeNull();
  } finally {
    for (const one of [anthropic, openai, local]) deleteConnection(one.id);
  }
});

test('a search is one Anthropic call with one use of web search and gives titles, addresses and snippets', async () => {
  const server = fakeModel([json(200, {
    id: 'msg', type: 'message', role: 'assistant', model: MODEL, stop_reason: 'end_turn', stop_sequence: null,
    usage: { input_tokens: 900, output_tokens: 40, server_tool_use: { web_search_requests: 1 } },
    content: [
      { type: 'server_tool_use', id: 'srv', name: 'web_search', input: { query: 'bun release' } },
      { type: 'web_search_tool_result', tool_use_id: 'srv', content: [{ type: 'web_search_result', url: 'https://bun.com/blog', title: 'Bun blog', encrypted_content: 'x', page_age: 'December 1, 2026' }] },
      { type: 'text', text: 'Bun 2 is out.', citations: [{ type: 'web_search_result_location', url: 'https://bun.com/blog', title: 'Bun blog', encrypted_index: 'y', cited_text: 'Bun 2.0 is released today' }] },
    ],
  })]);
  try {
    const searched = await anthropicSearch(new Anthropic({ baseURL: server.url, apiKey: 'k', maxRetries: 0 }), 'bun release', MODEL, new AbortController().signal);
    expect(server.seen[0]?.body).toMatchObject({ model: MODEL, tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 1, allowed_callers: ['direct'] }] });
    expect(searched.searches).toBe(1);
    expect(shownSearch({ found: searched.found, failure: searched.failure, spent: searched.usage }).text).toBe('1. Bun blog\n   https://bun.com/blog (December 1, 2026)\n   Bun 2.0 is released today');
  } finally {
    server.stop();
  }
});

test('a search is one OpenAI Responses call with the web search tool, read from its citations', async () => {
  const text = 'Bun 2.0 came out in December.';
  const server = fakeModel([json(200, {
    id: 'resp', object: 'response', created_at: 0, model: 'gpt-6', status: 'completed',
    usage: { input_tokens: 700, output_tokens: 30, total_tokens: 730, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
    output: [
      { type: 'web_search_call', id: 'ws', status: 'completed', action: { type: 'search', query: 'bun release', sources: [{ type: 'url', url: 'https://github.com/oven-sh/bun/releases' }] } },
      { type: 'message', id: 'msg', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text, annotations: [{ type: 'url_citation', url: 'https://bun.com/blog', title: 'Bun blog', start_index: 0, end_index: text.length }] }] },
    ],
  })]);
  try {
    const searched = await openaiSearch(new OpenAI({ baseURL: server.url, apiKey: 'k', maxRetries: 0 }), 'bun release', 'gpt-6', new AbortController().signal);
    expect(server.seen[0]?.body).toMatchObject({ tools: [{ type: 'web_search' }], max_tool_calls: 1, include: ['web_search_call.action.sources'] });
    expect(searched.searches).toBe(1);
    expect(searched.found.map((one) => [one.url, one.snippet])).toEqual([['https://github.com/oven-sh/bun/releases', ''], ['https://bun.com/blog', text]]);
  } finally {
    server.stop();
  }
});

test('the search call and its fee count as spend of the run that searched', async () => {
  const answers: Answer[] = [
    { message: { role: 'assistant', parts: [{ type: 'tool_call', id: 'c1', name: 'WebSearch', input: { query: 'bun release' } }] }, stop: 'tools', refusal: '', usage: TURN },
    { message: { role: 'assistant', parts: [{ type: 'text', text: 'done' }] }, stop: 'done', refusal: '', usage: TURN },
  ];
  const port: ModelPort = { limits: async () => ({ window: null, output: 1000 }), async *turn() { const answer = answers.shift(); if (answer) yield { kind: 'answer', answer }; } };
  const search = webSearchTool(async () => ({ found: [], failure: '', spent: withFee({ found: [], usage: SEARCH, searches: 1, failure: '' }, MODEL) }));
  const events: AgentEvent[] = [];
  for await (const ev of runLoop({ port, model: MODEL, system: 's', tools: [search], prompt: [{ type: 'text', text: 'go' }], maxTurns: 5, signal: new AbortController().signal, guard: () => ({ allow: true }), store: memoryStore(), scratch, sessionId: null, fork: false, taskId: 't' })) events.push(ev);
  const pulse = events.flatMap((ev) => (ev.type === 'pulse' ? [ev.pulse] : [])).at(-1);
  expect(feeTokens(MODEL, 1)).toBeGreaterThan(0);
  expect(pulse?.input).toBe(TURN.input * 2 + SEARCH.input + feeTokens(MODEL, 1));
  expect(pulse?.tokens).toBe(TURN.output * 2 + SEARCH.output);
});
