import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { argumentsOf, toolNameFor } from './adapters/duckdock/toolCallRepair.js';
import type { ToolDecl } from './adapters/duckdock/transcript.js';

export const MAX_TEXT_CALL_CHARS = 256_000;
const TAG_OPEN = '<tool_call>';
const TAG_CLOSE = '</tool_call>';
const FUNCTION_OPEN = /^<function=([\w.:-]+)>/;
const FUNCTION_CLOSE = '</function>';
const PARAMETER = /<parameter=([\w.:-]+)>([\s\S]*?)<\/parameter>/g;
const FENCE = /^```(?:json|tool_call|tool)?[ \t]*\r?\n([\s\S]*?)\r?\n```/;
const BRACKET = /^\[(?:tool:)?([\w.:-]+)\][ \t]*\r?\n?[ \t]*(?=\{)/;
const ARGUMENT_KEYS = ['arguments', 'parameters', 'input', 'args'] as const;

export interface TextCall { name: string; input: Record<string, unknown> }
interface Found { name: string; args: unknown; end: number }

const callShape = z.object({ name: z.string(), arguments: z.unknown(), parameters: z.unknown(), input: z.unknown(), args: z.unknown() }).partial().required({ name: true });

function jsonEnd(text: string, start: number): number | null {
  let depth = 0;
  let quoted = false;
  for (let at = start; at < text.length; at += 1) {
    const c = text[at];
    if (quoted) {
      if (c === '\\') at += 1;
      else if (c === '"') quoted = false;
      continue;
    }
    if (c === '"') quoted = true;
    else if (c === '{') depth += 1;
    else if (c === '}' && --depth === 0) return at + 1;
  }
  return null;
}

function jsonCall(json: string): { name: string; args: unknown } | null {
  const call = readJson(json, callShape);
  if (!call) return null;
  const key = ARGUMENT_KEYS.find((k) => call[k] !== undefined);
  return { name: call.name, args: key ? call[key] : {} };
}

function objectAt(text: string, at: number): Found | null {
  const end = text[at] === '{' ? jsonEnd(text, at) : null;
  const call = end === null ? null : jsonCall(text.slice(at, end));
  return call && end !== null ? { ...call, end } : null;
}

function functionAt(text: string, at: number): Found | null {
  const head = FUNCTION_OPEN.exec(text.slice(at));
  const close = head ? text.indexOf(FUNCTION_CLOSE, at) : -1;
  if (!head?.[1] || close < 0) return null;
  const body = text.slice(at + head[0].length, close);
  const args = Object.fromEntries([...body.matchAll(PARAMETER)].map((p) => [p[1] ?? '', (p[2] ?? '').replace(/^\r?\n/, '').replace(/\r?\n$/, '')]));
  return { name: head[1], args, end: close + FUNCTION_CLOSE.length };
}

function taggedAt(text: string, at: number): Found | null {
  if (!text.startsWith(TAG_OPEN, at)) return null;
  const close = text.indexOf(TAG_CLOSE, at);
  if (close < 0) return null;
  const inner = text.slice(at + TAG_OPEN.length, close);
  const start = inner.length - inner.trimStart().length;
  const found = objectAt(inner, start) ?? functionAt(inner, start);
  return found && !inner.slice(found.end).trim() ? { ...found, end: close + TAG_CLOSE.length } : null;
}

function fencedAt(text: string, at: number): Found | null {
  const fence = FENCE.exec(text.slice(at));
  const inner = fence?.[1]?.trim();
  const found = inner ? objectAt(inner, 0) : null;
  return fence && found && found.end === inner?.length ? { ...found, end: at + fence[0].length } : null;
}

function bracketAt(text: string, at: number): Found | null {
  const head = BRACKET.exec(text.slice(at));
  if (!head?.[1]) return null;
  const start = at + head[0].length;
  const end = jsonEnd(text, start);
  const args = end === null ? undefined : readJson(text.slice(start, end), z.record(z.string(), z.unknown()));
  return args && end !== null ? { name: head[1], args, end } : null;
}

const SCANS = [taggedAt, functionAt, fencedAt, bracketAt, (text: string, at: number) => objectAt(text, at)];

function callAt(text: string, at: number, tools: ToolDecl[]): (TextCall & { end: number }) | null {
  const names = tools.map((t) => t.name);
  for (const scan of SCANS) {
    const found = scan(text, at);
    const name = found ? toolNameFor(found.name, names) : null;
    const tool = tools.find((t) => t.name === name);
    if (found && tool) return { name: tool.name, input: argumentsOf(typeof found.args === 'string' ? found.args : JSON.stringify(found.args ?? {}), { ...tool.inputSchema }), end: found.end };
  }
  return null;
}

const skipBlank = (text: string, at: number) => at + (text.slice(at).length - text.slice(at).trimStart().length);

export function textToolCalls(text: string, tools: ToolDecl[]): TextCall[] | null {
  if (!tools.length || !text.trim() || text.length > MAX_TEXT_CALL_CHARS) return null;
  const calls: TextCall[] = [];
  let at = skipBlank(text, 0);
  while (at < text.length) {
    const call = callAt(text, at, tools);
    if (!call) return null;
    calls.push({ name: call.name, input: call.input });
    at = skipBlank(text, call.end);
  }
  return calls.length ? calls : null;
}

export const textCallBlock = (name: string, args: string): string => `${TAG_OPEN}\n{"name":${JSON.stringify(name)},"arguments":${args}}\n${TAG_CLOSE}`;

export const textToolsPrompt = (tools: ToolDecl[]): string => [
  'You can call tools. To call one, answer with nothing but one block per call, in this exact form:',
  `${TAG_OPEN}\n{"name": "<tool name>", "arguments": {<arguments as JSON>}}\n${TAG_CLOSE}`,
  'Several blocks in one answer run several calls. The results come back in the next message inside <tool_response> blocks. When the work is done, answer in plain text without any block.',
  'The tools, each with its JSON schema of arguments:',
  ...tools.map((t) => JSON.stringify({ name: t.name, description: t.description, parameters: t.inputSchema })),
].join('\n');

export const textToolResponse = (name: string, text: string, isError: boolean): string => `<tool_response>\n${JSON.stringify({ name, ...(isError ? { error: true } : {}), content: text })}\n</tool_response>`;
