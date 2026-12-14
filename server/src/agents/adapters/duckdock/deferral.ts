import { z } from 'zod';
import type { LoopTool } from './loop.js';
import { repairedInput } from './toolCallRepair.js';
import type { ToolDecl } from './transcript.js';

export const SEARCH_TOOL = 'ToolSearch';
export const CALL_TOOL = 'ToolCall';
export const SEARCH_HITS = 5;
const SELECT = 'select:';
const NAME_WEIGHT = 2;

const searchInput = z.object({ query: z.string() });
const callInput = z.object({ name: z.string(), input: z.record(z.string(), z.unknown()).default({}) });

export interface Offer { shown: LoopTool[]; decls: ToolDecl[]; hidden: Map<string, LoopTool> }
export type Unwrapped = { name: string; input: Record<string, unknown> } | { answer: string };

const declOf = ({ name, description, inputSchema }: LoopTool): ToolDecl => ({ name, description, inputSchema });
const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function scoreOf(tool: LoopTool, words: string[]): number {
  const name = wordsOf(tool.name);
  const about = wordsOf(tool.description);
  return words.reduce((sum, word) => sum + (name.includes(word) ? NAME_WEIGHT : 0) + (about.includes(word) ? 1 : 0), 0);
}

function found(query: string, hidden: LoopTool[]): LoopTool[] {
  const trimmed = query.trim();
  if (trimmed.startsWith(SELECT)) {
    const wanted = new Set(trimmed.slice(SELECT.length).split(',').map((name) => name.trim()));
    return hidden.filter((tool) => wanted.has(tool.name));
  }
  const exact = hidden.find((tool) => tool.name === trimmed);
  if (exact) return [exact];
  const words = wordsOf(trimmed);
  return hidden.map((tool) => ({ tool, score: scoreOf(tool, words) })).filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score).slice(0, SEARCH_HITS).map((hit) => hit.tool);
}

const shownDefinition = (tool: LoopTool): string => `## ${tool.name}\n${tool.description}\nInput schema: ${JSON.stringify(tool.inputSchema)}`;

function searchTool(hidden: LoopTool[]): LoopTool {
  const names = hidden.map((tool) => tool.name).join(', ');
  return {
    name: SEARCH_TOOL,
    description: [
      'Some tools are deferred: only their names are listed here, and their definitions are loaded on demand.',
      `Search them by words, or load them by name with "${SELECT}name1,name2". The answer gives each tool's description and input schema; call the tool with ${CALL_TOOL} then.`,
      `Deferred tools: ${names}`,
    ].join('\n'),
    inputSchema: { type: 'object', properties: { query: { type: 'string', description: `Words to search for, or "${SELECT}" and tool names separated by commas` } }, required: ['query'] },
    input: searchInput,
    parallel: true,
    run: ({ query }) => {
      const hits = found(String(query), hidden);
      if (!hits.length) return { text: `No deferred tool matches "${String(query)}". Deferred tools: ${names}` };
      return { text: [...hits.map(shownDefinition), `Call one with ${CALL_TOOL}: {"name": "<tool name>", "input": {<arguments by its schema>}}.`].join('\n\n') };
    },
  };
}

const callDecl: ToolDecl = {
  name: CALL_TOOL,
  description: `Call a deferred tool after ${SEARCH_TOOL} has shown its definition: name is the tool's name, input holds its arguments by its input schema.`,
  inputSchema: { type: 'object', properties: { name: { type: 'string' }, input: { type: 'object' } }, required: ['name', 'input'] },
};

export function offerOf(tools: LoopTool[]): Offer {
  const deferred = tools.filter((tool) => tool.deferred === true);
  const kept = tools.filter((tool) => tool.deferred !== true);
  if (!deferred.length) return { shown: kept, decls: kept.map(declOf), hidden: new Map() };
  const search = searchTool(deferred);
  const shown = [...kept, search];
  return { shown, decls: [...shown.map(declOf), callDecl], hidden: new Map(deferred.map((tool) => [tool.name, tool])) };
}

export function unwrapped(call: { name: string; input: Record<string, unknown> }, hidden: Map<string, LoopTool>): Unwrapped {
  if (hidden.has(call.name)) return { answer: `"${call.name}" is a deferred tool. Load its definition with ${SEARCH_TOOL}, then call it with ${CALL_TOOL}: {"name": "${call.name}", "input": {…}}.` };
  if (call.name !== CALL_TOOL) return call;
  const parsed = callInput.safeParse(call.input);
  if (!parsed.success) return { answer: `${CALL_TOOL} needs {"name": "<tool name>", "input": {…}}.\n${z.prettifyError(parsed.error)}` };
  const tool = hidden.get(parsed.data.name);
  if (!tool) return { answer: `No deferred tool is named "${parsed.data.name}". Find it with ${SEARCH_TOOL}.` };
  return { name: tool.name, input: repairedInput(parsed.data.input, { ...tool.inputSchema }) };
}

export function shownCall(name: string, input: Record<string, unknown>): { name: string; input: Record<string, unknown> } {
  const inner = name === CALL_TOOL ? callInput.safeParse(input).data : undefined;
  return inner ?? { name, input };
}
