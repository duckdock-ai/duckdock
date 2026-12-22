import type { Message, TurnEvent, TurnRequest } from '../../src/agents/adapters/duckdock/transcript.js';
import { z } from 'zod';
import { noteBreach } from './breaches.js';
import { fakeServer } from './server.js';
export type Reply = (request: Request) => Response | Promise<Response>;

export interface FakeModel { url: string; seen: { path: string; body: unknown }[]; stop(): Promise<void> }

export function fakeModel(replies: Reply[], fallback?: Reply): FakeModel {
  const seen: FakeModel['seen'] = [];
  const queue = [...replies];
  const server = fakeServer(async (request) => {
    const text = await request.text();
    seen.push({ path: new URL(request.url).pathname, body: text ? JSON.parse(text) : null });
    const reply = queue.shift() ?? fallback;
    if (reply) return reply(request);
    noteBreach(`the fake model got request ${seen.length} but ${replies.length} replies were scripted: script the reply or give a fallback`);
    return new Response('no reply scripted', { status: 500 });
  });
  return { url: server.url, seen, stop: server.stop };
}

export const inTurn = (replies: Reply[]): Reply => {
  const queue = [...replies];
  return (request) => {
    if (!new URL(request.url).pathname.endsWith('/messages')) return Response.json({ error: 'not here' }, { status: 404 });
    const reply = queue.shift();
    if (reply) return reply(request);
    noteBreach(`the fake model got one more turn than the ${replies.length} scripted: script the reply`);
    return Response.json({ error: 'no reply scripted' }, { status: 500 });
  };
};

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): Reply => () => Response.json(body, { status, headers });
export const anthropicError = (status: number, type: string, message: string, headers: Record<string, string> = {}): Reply => json(status, { type: 'error', error: { type, message } }, headers);

const sse = (events: { event: string; data: unknown }[]) => events.map((e) => `event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`).join('');
const USAGE = { input_tokens: 10, output_tokens: 3, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

export const anthropicEvents = (text: string) => [
  { event: 'message_start', data: { type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, usage: USAGE } } },
  { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
  { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } },
  { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
  { event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: USAGE.output_tokens } } },
  { event: 'message_stop', data: { type: 'message_stop' } },
];

const SSE_HEADERS = { 'content-type': 'text/event-stream' };
export const anthropicAnswer = (text: string): Reply => () => new Response(sse(anthropicEvents(text)), { headers: SSE_HEADERS });
export const anthropicStreamError = (type: string): Reply => () => new Response(sse([anthropicEvents('')[0] ?? { event: 'ping', data: {} }, { event: 'error', data: { type: 'error', error: { type, message: type } } }]), { headers: SSE_HEADERS });

export const stalled = (): Reply => () => new Response(new ReadableStream({
  start(controller) {
    const first = anthropicEvents('')[0];
    if (first) controller.enqueue(new TextEncoder().encode(sse([first])));
  },
}), { headers: SSE_HEADERS });

export const turnRequest = (messages: Message[] = [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }], signal = new AbortController().signal): TurnRequest => ({ model: 'claude-test', system: 'be good', tools: [], messages, signal });

export async function drained(events: AsyncIterable<TurnEvent>): Promise<TurnEvent[]> {
  const all: TurnEvent[] = [];
  for await (const ev of events) all.push(ev);
  return all;
}


export interface FakeCall { id: string; name: string; args: string }
export interface FakeThought { text: string; signature: string }
export interface FakeTransformation { type: string; path: string; reason: string }
export interface FakeFailure { status: number; type: string; message: string }
export interface FakeTurn { repeat?: boolean; fail?: FakeFailure; transformations?: FakeTransformation[]; thinking?: FakeThought; text?: string; calls?: FakeCall[]; cut?: boolean; hold?: boolean; input?: number; output?: number; cached?: number }
export type Protocol = 'anthropic' | 'responses' | 'chat';
export interface Received { protocol: Protocol; body: Record<string, unknown>; beta: string | null }
export interface ScriptedModel { url: string; requests: Received[]; arrived(count: number): Promise<void>; everyTurnUsed(): void; stop(): Promise<void> }

interface Frame { event?: string; data: unknown }
const DEFAULT_INPUT = 100;
const DEFAULT_OUTPUT = 10;
const MODELS = { data: [{ id: 'm', object: 'model', created: 0, owned_by: 'fake' }], object: 'list' };

const halves = (text: string): string[] => (text.length < 2 ? [text] : [text.slice(0, text.length >> 1), text.slice(text.length >> 1)]);
const usageOf = (turn: FakeTurn) => ({ input: turn.input ?? DEFAULT_INPUT, output: turn.output ?? DEFAULT_OUTPUT, cached: turn.cached ?? 0 });

function anthropicFrames(turn: FakeTurn, n: number): Frame[] {
  const u = usageOf(turn);
  const frames: Frame[] = [{ event: 'message_start', data: { type: 'message_start', message: { id: `msg_${n}`, type: 'message', role: 'assistant', model: 'm', content: [], stop_reason: null, stop_sequence: null, ...(turn.transformations ? { input_transformations: turn.transformations } : {}), usage: { input_tokens: u.input, output_tokens: 0, cache_read_input_tokens: u.cached, cache_creation_input_tokens: 0 } } } }];
  let index = 0;
  if (turn.thinking) {
    frames.push({ event: 'content_block_start', data: { type: 'content_block_start', index, content_block: { type: 'thinking', thinking: '', signature: '' } } });
    frames.push({ event: 'content_block_delta', data: { type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking: turn.thinking.text } } });
    frames.push({ event: 'content_block_delta', data: { type: 'content_block_delta', index, delta: { type: 'signature_delta', signature: turn.thinking.signature } } });
    frames.push({ event: 'content_block_stop', data: { type: 'content_block_stop', index } });
    index += 1;
  }
  if (turn.text) {
    frames.push({ event: 'content_block_start', data: { type: 'content_block_start', index, content_block: { type: 'text', text: '' } } });
    for (const piece of halves(turn.text)) frames.push({ event: 'content_block_delta', data: { type: 'content_block_delta', index, delta: { type: 'text_delta', text: piece } } });
    frames.push({ event: 'content_block_stop', data: { type: 'content_block_stop', index } });
    index += 1;
  }
  for (const call of turn.calls ?? []) {
    frames.push({ event: 'content_block_start', data: { type: 'content_block_start', index, content_block: { type: 'tool_use', id: call.id, name: call.name, input: {} } } });
    for (const piece of halves(call.args)) frames.push({ event: 'content_block_delta', data: { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: piece } } });
    frames.push({ event: 'content_block_stop', data: { type: 'content_block_stop', index } });
    index += 1;
  }
  const stop = turn.cut ? 'max_tokens' : turn.calls?.length ? 'tool_use' : 'end_turn';
  frames.push({ event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: u.output } } });
  frames.push({ event: 'message_stop', data: { type: 'message_stop' } });
  return frames;
}

function responseItems(turn: FakeTurn, n: number) {
  const message = turn.text ? [{ id: `msg_${n}`, type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: turn.text, annotations: [], logprobs: [] }] }] : [];
  const calls = (turn.calls ?? []).map((c, i) => ({ id: `fc_${n}_${i}`, type: 'function_call', call_id: c.id, name: c.name, arguments: c.args, status: 'completed' }));
  return [...message, ...calls];
}

function responsesFrames(turn: FakeTurn, n: number): Frame[] {
  const u = usageOf(turn);
  const items = responseItems(turn, n);
  const base = { id: `resp_${n}`, object: 'response', created_at: 0, model: 'm', error: null, incomplete_details: null, output: [] as unknown[], usage: null as unknown };
  const frames: Frame[] = [{ data: { type: 'response.created', response: { ...base, status: 'in_progress' } } }];
  for (const [at, item] of items.entries()) {
    if (item.type === 'message') {
      frames.push({ data: { type: 'response.output_item.added', output_index: at, item: { ...item, status: 'in_progress', content: [] } } });
      frames.push({ data: { type: 'response.content_part.added', item_id: item.id, output_index: at, content_index: 0, part: { type: 'output_text', text: '', annotations: [], logprobs: [] } } });
      for (const piece of halves(turn.text ?? '')) frames.push({ data: { type: 'response.output_text.delta', item_id: item.id, output_index: at, content_index: 0, delta: piece, logprobs: [] } });
    } else {
      frames.push({ data: { type: 'response.output_item.added', output_index: at, item: { ...item, status: 'in_progress', arguments: '' } } });
      for (const piece of halves('arguments' in item ? item.arguments : '')) frames.push({ data: { type: 'response.function_call_arguments.delta', item_id: item.id, output_index: at, delta: piece } });
    }
    frames.push({ data: { type: 'response.output_item.done', output_index: at, item } });
  }
  const usage = { input_tokens: u.input, output_tokens: u.output, total_tokens: u.input + u.output, input_tokens_details: { cached_tokens: u.cached }, output_tokens_details: { reasoning_tokens: 0 } };
  const end = turn.cut ? { type: 'response.incomplete', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } : { type: 'response.completed', status: 'completed', incomplete_details: null };
  frames.push({ data: { type: end.type, response: { ...base, status: end.status, incomplete_details: end.incomplete_details, output: items, usage } } });
  return frames.map((f, i) => ({ data: { ...(f.data as object), sequence_number: i } }));
}

function chatFrames(turn: FakeTurn, n: number): Frame[] {
  const u = usageOf(turn);
  const chunk = (delta: Record<string, unknown>, finish: string | null = null): Frame => ({ data: { id: `chatcmpl_${n}`, object: 'chat.completion.chunk', created: 0, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] } });
  const frames: Frame[] = [chunk({ role: 'assistant', content: '' })];
  for (const piece of turn.text ? halves(turn.text) : []) frames.push(chunk({ content: piece }));
  for (const [index, call] of (turn.calls ?? []).entries()) {
    frames.push(chunk({ tool_calls: [{ index, id: call.id, type: 'function', function: { name: call.name, arguments: '' } }] }));
    for (const piece of halves(call.args)) frames.push(chunk({ tool_calls: [{ index, function: { arguments: piece } }] }));
  }
  frames.push(chunk({}, turn.cut ? 'length' : turn.calls?.length ? 'tool_calls' : 'stop'));
  frames.push({ data: { id: `chatcmpl_${n}`, object: 'chat.completion.chunk', created: 0, model: 'm', choices: [], usage: { prompt_tokens: u.input, completion_tokens: u.output, total_tokens: u.input + u.output, prompt_tokens_details: { cached_tokens: u.cached } } } });
  frames.push({ data: '[DONE]' });
  return frames;
}

const chatAnswer = (turn: FakeTurn, n: number) => {
  const u = usageOf(turn);
  return { id: `chatcmpl_${n}`, object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, message: { role: 'assistant', content: turn.text ?? '' }, finish_reason: 'stop' }], usage: { prompt_tokens: u.input, completion_tokens: u.output, total_tokens: u.input + u.output } };
};

const FRAMES: Record<Protocol, (turn: FakeTurn, n: number) => Frame[]> = { anthropic: anthropicFrames, responses: responsesFrames, chat: chatFrames };
const encode = (f: Frame) => `${f.event ? `event: ${f.event}\n` : ''}data: ${typeof f.data === 'string' ? f.data : JSON.stringify(f.data)}\n\n`;

function protocolOf(path: string): Protocol | null {
  if (path.endsWith('/messages')) return 'anthropic';
  if (path.endsWith('/responses')) return 'responses';
  return path.endsWith('/chat/completions') ? 'chat' : null;
}

function streamed(frames: Frame[], hold: boolean, signal: AbortSignal): Response {
  const encoder = new TextEncoder();
  const shown = hold ? frames.slice(0, 1) : frames;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const f of shown) controller.enqueue(encoder.encode(encode(f)));
      if (!hold) { controller.close(); return; }
      signal.addEventListener('abort', () => controller.close(), { once: true });
    },
  });
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

function turnAt(turns: FakeTurn[], n: number): FakeTurn | undefined {
  const last = turns.at(-1);
  return turns[n] ?? (last?.repeat ? last : undefined);
}

export function scriptedModel(turns: FakeTurn[]): ScriptedModel {
  if (turns.slice(0, -1).some((turn) => turn.repeat)) throw new Error('only the last scripted turn may repeat');
  const requests: Received[] = [];
  const waiting: { count: number; done: () => void }[] = [];
  let next = 0;
  const server = fakeModel([], (request) => answer(request));
  const answer: Reply = (request) => {
    const protocol = protocolOf(new URL(request.url).pathname);
    if (request.method === 'GET' && request.url.endsWith('/models')) return Response.json(MODELS);
    if (request.method !== 'POST' || !protocol) return Response.json({ error: 'not here' }, { status: 404 });
    const body = z.record(z.string(), z.unknown()).parse(server.seen.findLast((one) => request.url.endsWith(one.path))?.body);
    requests.push({ protocol, body, beta: request.headers.get('anthropic-beta') });
    for (const w of waiting.filter((one) => requests.length >= one.count)) w.done();
    const n = next;
    next += 1;
    const turn = turnAt(turns, n);
    if (!turn) {
      noteBreach(`the scripted model got request ${n + 1} but ${turns.length} turns were scripted: script the turn, or mark the last turn repeat`);
      return Response.json({ type: 'error', error: { type: 'api_error', message: 'no turn scripted' } }, { status: 500 });
    }
    if (turn.fail) return Response.json({ type: 'error', error: { type: turn.fail.type, message: turn.fail.message } }, { status: turn.fail.status });
    if (protocol === 'chat' && body.stream !== true) return Response.json(chatAnswer(turn, n));
    return streamed(FRAMES[protocol](turn, n), turn.hold === true, request.signal);
  };
  return {
    url: server.url,
    requests,
    arrived: (count) => (requests.length >= count ? Promise.resolve() : new Promise((done) => { waiting.push({ count, done }); })),
    everyTurnUsed: () => { if (next < turns.length) throw new Error(`the scripted model answered ${next} of ${turns.length} scripted turns`); },
    stop: server.stop,
  };
}
