import type { Message, TurnEvent, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';

export type Reply = (request: Request) => Response | Promise<Response>;

export interface FakeModel { url: string; seen: { path: string; body: unknown }[]; stop(): void }

export function fakeModel(replies: Reply[], fallback?: Reply): FakeModel {
  const seen: FakeModel['seen'] = [];
  const queue = [...replies];
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    async fetch(request) {
      const text = await request.text();
      seen.push({ path: new URL(request.url).pathname, body: text ? JSON.parse(text) : null });
      const reply = queue.shift() ?? fallback;
      return reply ? reply(request) : new Response('no reply scripted', { status: 500 });
    },
  });
  return { url: `http://127.0.0.1:${server.port}`, seen, stop: () => { void server.stop(true); } };
}

export const inTurn = (replies: Reply[]): Reply => {
  const queue = [...replies];
  return (request) => (new URL(request.url).pathname.endsWith('/messages') ? (queue.shift() ?? json(500, { error: 'no reply scripted' }))(request) : Response.json({ error: 'not here' }, { status: 404 }));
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
