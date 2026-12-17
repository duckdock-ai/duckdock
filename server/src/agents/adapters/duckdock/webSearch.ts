import { z } from 'zod';
import { declared } from './fileTools.js';
import type { LoopTool, ToolAnswer } from './loop.js';
import type { Usage } from './transcript.js';
import type { Found } from '../../webSearch.js';

export const SEARCH_TOOL = 'WebSearch';
export const QUERY_CHARS = 400;

export interface SearchDone { found: Found[]; failure: string; spent: Usage }
export type Search = (query: string, signal: AbortSignal) => Promise<SearchDone>;

const searchInput = z.object({
  query: z.string().trim().min(1).max(QUERY_CHARS).describe('What to search for, in the words a person would type into a search engine'),
});

const lineOf = (one: Found, at: number): string => [`${at + 1}. ${one.title || one.url}`, `   ${one.url}${one.age ? ` (${one.age})` : ''}`, ...(one.snippet ? [`   ${one.snippet}`] : [])].join('\n');

export function shownSearch(done: SearchDone): ToolAnswer {
  if (done.failure && !done.found.length) return { text: `The search failed: ${done.failure}.`, isError: true, spent: done.spent };
  return { text: done.found.length ? done.found.map(lineOf).join('\n\n') : 'The search found nothing.', spent: done.spent };
}

export const webSearchTool = (search: Search): LoopTool => ({
  name: SEARCH_TOOL, parallel: true, input: searchInput, inputSchema: declared(searchInput),
  description: 'Search the web and get the results: for each, its title, address and a short piece of what the page says. One call is one search, and each search is paid. Read a result in full with WebFetch.',
  run: async (raw, signal) => shownSearch(await search(searchInput.parse(raw).query, signal)),
});
