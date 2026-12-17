import type Anthropic from '@anthropic-ai/sdk';
import type OpenAI from 'openai';
import type { Response } from 'openai/resources/responses/responses';
import { addUsage, NO_USAGE, type Usage } from './adapters/duckdock/transcript.js';
import { anthropicUsage } from './anthropicTurn.js';
import { openaiUsage } from './openaiTurn.js';
import { priceOf } from './prices.js';

export const SEARCH_FEE_DOLLARS = 0.01;
export const SEARCH_ANSWER_TOKENS = 1024;
export const SEARCH_RESULTS = 8;
const PER_MILLION = 1_000_000;
export const SEARCH_INSTRUCTIONS = 'Search the web once for the query you are given. Then, for each result that bears on the query, write one short line with what the page says about it. Do not answer from memory and do not search again.';

export interface Found { title: string; url: string; snippet: string; age: string }
export interface Searched { found: Found[]; usage: Usage; searches: number; failure: string }

export function feeTokens(model: string, searches: number): number {
  const input = priceOf(model).input;
  return input > 0 ? Math.round((searches * SEARCH_FEE_DOLLARS * PER_MILLION) / input) : 0;
}

export function withFee(searched: Searched, model: string): Usage {
  return addUsage(searched.usage, { ...NO_USAGE, input: feeTokens(model, searched.searches) });
}

function merged(found: Found[]): Found[] {
  const byUrl = new Map<string, Found>();
  for (const one of found) {
    const before = byUrl.get(one.url);
    byUrl.set(one.url, before ? { ...before, title: before.title || one.title, age: before.age || one.age, snippet: [before.snippet, one.snippet].filter(Boolean).join(' … ') } : one);
  }
  return [...byUrl.values()].slice(0, SEARCH_RESULTS);
}

export async function anthropicSearch(client: Anthropic, query: string, model: string, signal: AbortSignal): Promise<Searched> {
  const response = await client.messages.create({
    model, max_tokens: SEARCH_ANSWER_TOKENS, system: SEARCH_INSTRUCTIONS, messages: [{ role: 'user', content: query }],
    tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 1, allowed_callers: ['direct'] }],
  }, { signal });
  const cited = response.content.flatMap((block) => (block.type === 'text' ? (block.citations ?? []).flatMap((c) => (c.type === 'web_search_result_location' ? [{ title: c.title ?? '', url: c.url, snippet: c.cited_text, age: '' }] : [])) : []));
  const results = response.content.flatMap((block) => (block.type === 'web_search_tool_result' && Array.isArray(block.content) ? block.content.map((r) => ({ title: r.title, url: r.url, snippet: '', age: r.page_age ?? '' })) : []));
  const failure = response.content.flatMap((block) => (block.type === 'web_search_tool_result' && !Array.isArray(block.content) ? [block.content.error_code] : [])).join(', ');
  const searches = response.usage.server_tool_use?.web_search_requests ?? 0;
  return { found: merged([...cited, ...results]), usage: anthropicUsage(response.usage), searches, failure };
}

function openaiFound(response: Response): Found[] {
  return response.output.flatMap((item): Found[] => {
    if (item.type === 'web_search_call') return item.action.type === 'search' ? (item.action.sources ?? []).map((s) => ({ title: '', url: s.url, snippet: '', age: '' })) : [];
    if (item.type !== 'message') return [];
    return item.content.flatMap((c) => (c.type === 'output_text' ? c.annotations.flatMap((a) => (a.type === 'url_citation' ? [{ title: a.title, url: a.url, snippet: c.text.slice(a.start_index, a.end_index).trim(), age: '' }] : [])) : []));
  });
}

export async function openaiSearch(client: OpenAI, query: string, model: string, signal: AbortSignal): Promise<Searched> {
  const response = await client.responses.create({
    model, instructions: SEARCH_INSTRUCTIONS, input: query, store: false, max_tool_calls: 1, tool_choice: 'required',
    tools: [{ type: 'web_search' }], include: ['web_search_call.action.sources'],
  }, { signal });
  const searches = response.output.filter((item) => item.type === 'web_search_call').length;
  const failed = response.output.some((item) => item.type === 'web_search_call' && item.status === 'failed');
  return { found: merged(openaiFound(response)), usage: openaiUsage(response), searches, failure: failed ? 'failed' : '' };
}
