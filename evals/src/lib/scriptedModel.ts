import { z } from 'zod';
import type { ScriptedCall, ScriptedPart, ScriptedTurn } from '../battery/types.js';

export const SCRIPTED_MODEL = 'scripted';
const WINDOW = 200_000;
const MAX_OUTPUT = 32_000;
const USAGE = { input: 100, output: 10 };
const PLAIN_ANSWER = 'OK';
const LAST_WORD = 'Done.';
const SSE = { 'content-type': 'text/event-stream' };
const NAMED_ID = /^\{\{(?:task|id):(.+)\}\}$/;

const asked = z.object({ stream: z.boolean().optional(), tools: z.array(z.unknown()).optional(), messages: z.array(z.object({ role: z.string(), content: z.unknown() })).default([]) });
const resultBlock = z.object({ type: z.literal('tool_result'), content: z.union([z.string(), z.array(z.object({ text: z.string().default('') }).loose())]) }).loose();
const named = z.union([z.object({ id: z.string(), title: z.string() }).loose().transform((one) => ({ id: one.id, name: one.title })), z.object({ id: z.string(), name: z.string() }).loose()]);
const namedList = z.union([named.transform((one) => [one]), z.array(z.unknown()).transform((all) => all.flatMap((one) => { const read = named.safeParse(one); return read.success ? [read.data] : []; }))]);

export interface ScriptedModel { url: string; requests: number; stop(): void }

const modelInfo = { type: 'model', id: SCRIPTED_MODEL, display_name: SCRIPTED_MODEL, created_at: new Date(0).toISOString(), max_input_tokens: WINDOW, max_tokens: MAX_OUTPUT };

type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> };

const parsedOr = (text: string): unknown => { try { return JSON.parse(text); } catch { return null; } };
const resultTexts = (content: unknown): string[] => (Array.isArray(content) ? content : []).flatMap((block) => {
  const read = resultBlock.safeParse(block);
  if (!read.success) return [];
  return typeof read.data.content === 'string' ? [read.data.content] : read.data.content.map((part) => part.text);
});

export function tasksSeen(messages: { role: string; content: unknown }[]): Map<string, string> {
  const seen = new Map<string, string>();
  for (const one of messages.filter((m) => m.role === 'user')) {
    for (const text of resultTexts(one.content)) {
      const made = namedList.safeParse(parsedOr(text));
      for (const one of made.success ? made.data : []) seen.set(one.name, one.id);
    }
  }
  return seen;
}

export function withTaskIds(value: unknown, seen: Map<string, string>): unknown {
  if (typeof value === 'string') { const title = NAMED_ID.exec(value)?.[1]; return title === undefined ? value : seen.get(title) ?? value; }
  if (Array.isArray(value)) return value.map((one) => withTaskIds(one, seen));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, withTaskIds(one, seen)]));
  return value;
}

function blocksOf(turn: ScriptedTurn, at: number, seen: Map<string, string>): Block[] {
  const text: Block[] = turn.text ? [{ type: 'text', text: turn.text }] : [];
  return [...text, ...(turn.calls ?? []).map((call: ScriptedCall, i): Block => ({ type: 'tool_use', id: `toolu_${at}_${i}`, name: call.name, input: z.record(z.string(), z.unknown()).parse(withTaskIds(call.input, seen)) }))];
}

function message(blocks: Block[], at: number) {
  const stop = blocks.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn';
  return { id: `msg_${at}`, type: 'message', role: 'assistant', model: SCRIPTED_MODEL, content: blocks, stop_reason: stop, stop_sequence: null, usage: { input_tokens: USAGE.input, output_tokens: USAGE.output, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } };
}

function frames(blocks: Block[], at: number): string {
  const whole = message(blocks, at);
  const events: { event: string; data: unknown }[] = [{ event: 'message_start', data: { type: 'message_start', message: { ...whole, content: [], stop_reason: null, usage: { ...whole.usage, output_tokens: 0 } } } }];
  for (const [index, block] of blocks.entries()) {
    const opened = block.type === 'text' ? { type: 'text', text: '' } : { type: 'tool_use', id: block.id, name: block.name, input: {} };
    const delta = block.type === 'text' ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) };
    events.push({ event: 'content_block_start', data: { type: 'content_block_start', index, content_block: opened } });
    events.push({ event: 'content_block_delta', data: { type: 'content_block_delta', index, delta } });
    events.push({ event: 'content_block_stop', data: { type: 'content_block_stop', index } });
  }
  events.push({ event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: whole.stop_reason, stop_sequence: null }, usage: { output_tokens: USAGE.output } } });
  events.push({ event: 'message_stop', data: { type: 'message_stop' } });
  return events.map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join('');
}

interface Quoted { quoted: string; turns: ScriptedTurn[]; fromMarker: boolean }
const NOT_SAID = -1;
function saidAt(part: Quoted, body: z.infer<typeof asked>): number {
  if (!part.fromMarker) return NOT_SAID;
  return body.messages.findLastIndex((one) => one.role !== 'assistant' && JSON.stringify(one).includes(part.quoted));
}
function turnFor(part: Quoted | undefined, body: z.infer<typeof asked>): { turn: ScriptedTurn; at: number } {
  if (!part || !body.tools?.length) return { turn: { text: PLAIN_ANSWER }, at: 0 };
  const from = saidAt(part, body);
  const at = body.messages.filter((one, index) => index > from && one.role === 'assistant').length;
  return { turn: part.turns[at] ?? { text: LAST_WORD }, at };
}

const quotedOf = (marker: string) => JSON.stringify(marker).slice(1, -1);

export const scriptedModel = (script: ScriptedTurn[], marker: string): ScriptedModel => scriptedParts([{ marker, turns: script }]);

export function scriptedParts(parts: ScriptedPart[]): ScriptedModel {
  const quoted: Quoted[] = parts.map((part) => ({ quoted: quotedOf(part.marker), turns: part.turns, fromMarker: part.fromMarker === true }));
  const served: ScriptedModel = { url: '', requests: 0, stop: () => undefined };
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    idleTimeout: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (request.method === 'GET' && path.endsWith('/models')) return Response.json({ data: [modelInfo], has_more: false, first_id: SCRIPTED_MODEL, last_id: SCRIPTED_MODEL });
      if (request.method === 'GET' && path.includes('/models/')) return Response.json(modelInfo);
      if (request.method !== 'POST' || !path.endsWith('/messages')) return Response.json({ type: 'error', error: { type: 'not_found_error', message: path } }, { status: 404 });
      served.requests += 1;
      const text = await request.text();
      const body = asked.parse(JSON.parse(text));
      const { turn, at } = turnFor(quoted.find((part) => text.includes(part.quoted)), body);
      const blocks = blocksOf(turn, at, tasksSeen(body.messages));
      return body.stream ? new Response(frames(blocks, at), { headers: SSE }) : Response.json(message(blocks, at));
    },
  });
  served.url = `http://127.0.0.1:${server.port}`;
  served.stop = () => { void server.stop(true); };
  return served;
}
