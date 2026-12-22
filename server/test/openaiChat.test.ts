import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { chatCompat, chatRequest, openaiChatTurn, openaiChatTurns, type ChatBody, type ChatStreams } from '../src/agents/openaiChatTurn.js';
import { UNKNOWN_SHAPE } from '../src/agents/modelEffort.js';
import { unguarded } from '../src/agents/modelRetry.js';
import { textToolCalls } from '../src/agents/textToolCalls.js';
import { argumentsOf, toolNameFor, unparsedInput } from '../src/agents/adapters/duckdock/toolCallRepair.js';
import { runLoop } from '../src/agents/adapters/duckdock/loop.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { Answer, Message, ModelPort, ToolDecl, TurnEvent, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';

const scratch = mkdtempSync(join(tmpdir(), 'duckdock-scratch-'));
afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });

const OUTPUT = 1000;
const LOCAL = chatCompat('http://localhost:11434/v1');
const tools: ToolDecl[] = [
  { name: 'read_file', description: 'read', inputSchema: { type: 'object', properties: { path: { type: 'string' }, limit: { type: 'integer' }, all: { type: 'boolean' }, range: { type: 'object', properties: { from: { type: 'number' } } } }, required: ['path'] } },
  { name: 'Bash', description: 'run', inputSchema: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
];
const history: Message[] = [
  { role: 'user', parts: [{ type: 'text', text: 'fix it' }] },
  { role: 'assistant', parts: [{ type: 'thinking', text: 'hm', signature: 's' }, { type: 'text', text: 'reading' }, { type: 'tool_call', id: 'c1', name: 'read_file', input: { path: 'a.ts' } }, { type: 'tool_call', id: 'c2', name: 'Bash', input: unparsedInput('{"command": "ls') }] },
  { role: 'user', parts: [{ type: 'tool_result', id: 'c1', text: 'body', isError: false, pictures: [] }, { type: 'tool_result', id: 'c2', text: 'bad json', isError: true, pictures: [] }, { type: 'text', text: 'note' }] },
];
const request = (messages: Message[], over: Partial<TurnRequest> = {}): TurnRequest => ({ model: 'm', system: 'be good', tools, messages, signal: new AbortController().signal, ...over });

function fakeStreams(turns: unknown[][], seen: ChatBody[] = []): ChatStreams {
  let at = 0;
  return {
    stream: async (body) => {
      seen.push(structuredClone(body));
      const chunks = turns[Math.min(at++, turns.length - 1)] ?? [];
      return (async function* () { yield* chunks; })();
    },
  };
}
const chunk = (delta: Record<string, unknown>, finish: string | null = null) => ({ choices: [{ index: 0, delta, finish_reason: finish }] });
const usage = (prompt: number, completion: number, cached = 0) => ({ choices: [], usage: { prompt_tokens: prompt, completion_tokens: completion, prompt_tokens_details: { cached_tokens: cached } } });
async function answerOf(events: AsyncIterable<TurnEvent>): Promise<Answer> {
  for await (const ev of events) if (ev.kind === 'answer') return ev.answer;
  throw new Error('no answer');
}

test('a local server gets system, max_tokens, usage in the stream, tool messages and the raw arguments it sent back', () => {
  const body = chatRequest(request(history), OUTPUT, LOCAL);
  expect(body).toMatchObject({ model: 'm', stream: true, stream_options: { include_usage: true }, max_tokens: OUTPUT });
  expect(body).not.toHaveProperty('max_completion_tokens');
  expect(body).not.toHaveProperty('store');
  expect(body).not.toHaveProperty('prompt_cache_key');
  expect(body.messages).toEqual([
    { role: 'system', content: 'be good' },
    { role: 'user', content: 'fix it' },
    { role: 'assistant', content: 'reading', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.ts"}' } }, { id: 'c2', type: 'function', function: { name: 'Bash', arguments: '{"command": "ls' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'body' },
    { role: 'tool', tool_call_id: 'c2', content: 'Error: bad json' },
    { role: 'user', content: 'note' },
  ]);
  expect(body.tools?.map((t) => (t.type === 'function' ? t.function.name : ''))).toEqual(['read_file', 'Bash']);
});

test('OpenAI itself gets developer, max_completion_tokens, store off, its effort and the session as the cache key', () => {
  const compat = chatCompat('https://api.openai.com/v1');
  const asked = request(history, { model: 'gpt-5', effort: 'max', sessionId: 's1' });
  const body = chatRequest(asked, OUTPUT, compat, false, { provider: 'openai', reasoning: undefined });
  expect(body).toMatchObject({ max_completion_tokens: OUTPUT, store: false, reasoning_effort: 'high', prompt_cache_key: 's1' });
  expect(body.messages[0]).toEqual({ role: 'developer', content: 'be good' });
});

test('another server gets an effort only when the catalog lists the efforts of the model', () => {
  const groq = chatCompat('https://api.groq.com/openai/v1');
  expect(chatRequest(request(history, { effort: 'max' }), OUTPUT, groq, false, { provider: 'groq', reasoning: { efforts: ['low', 'medium', 'high'] } }).reasoning_effort).toBe('high');
  expect(chatRequest(request(history, { effort: 'low', sessionId: 's1' }), OUTPUT, LOCAL, false, { provider: null, reasoning: { toggle: true } })).not.toHaveProperty('reasoning_effort');
  expect(chatRequest(request(history, { sessionId: 's1' }), OUTPUT, LOCAL)).not.toHaveProperty('prompt_cache_key');
  expect(groq.maxTokensField).toBe('max_completion_tokens');
});

test('Mistral gets the tool name on a tool message and no stream_options', () => {
  const body = chatRequest(request(history), OUTPUT, chatCompat('https://api.mistral.ai/v1'));
  expect(JSON.stringify(body.messages[3])).toBe('{"role":"tool","tool_call_id":"c1","content":"body","name":"read_file"}');
  expect(body).not.toHaveProperty('stream_options');
});

test('tool call pieces are put together by index, with a repaired name and arguments, and usage is read from the last chunk', async () => {
  const streams = fakeStreams([[
    chunk({ reasoning_content: 'thinking' }),
    chunk({ content: 'Let me look.' }),
    chunk({ tool_calls: [{ index: 0, id: 'a', function: { name: 'Read-File', arguments: '{"path":' } }] }),
    chunk({ tool_calls: [{ index: 1, id: 'b', function: { name: 'bash', arguments: '' } }] }),
    chunk({ tool_calls: [{ index: 0, function: { arguments: '"x.ts","limit":"20","range":"{\\"from\\":\\"3\\"}"}' } }] }),
    chunk({ tool_calls: [{ index: 1, function: { arguments: '{"command":"ls"}' } }] }, 'tool_calls'),
    usage(50, 9, 30),
  ]]);
  const events: TurnEvent[] = [];
  for await (const ev of openaiChatTurn(streams, request([]), OUTPUT, { compat: LOCAL })) events.push(ev);
  expect(events.filter((e) => e.kind === 'thinking')).toEqual([{ kind: 'thinking', on: true }, { kind: 'thinking', on: false }]);
  const answer = events.flatMap((e) => (e.kind === 'answer' ? [e.answer] : []))[0];
  expect(answer?.stop).toBe('tools');
  expect(answer?.usage).toEqual({ input: 50, output: 9, cacheRead: 30, cacheWrite: 0 });
  expect(answer?.message.parts).toEqual([
    { type: 'text', text: 'Let me look.' },
    { type: 'tool_call', id: 'a', name: 'read_file', input: { path: 'x.ts', limit: 20, range: { from: 3 } } },
    { type: 'tool_call', id: 'b', name: 'Bash', input: { command: 'ls' } },
  ]);
});

test('arguments that are not JSON reach the loop as they were, and the model is told so instead of a call with nothing', async () => {
  const answer = await answerOf(openaiChatTurn(fakeStreams([[chunk({ tool_calls: [{ index: 0, id: 'a', function: { name: 'Bash', arguments: '{"command": "ls' } }] }, 'tool_calls')]]), request([]), OUTPUT, { compat: LOCAL }));
  expect(answer.message.parts).toEqual([{ type: 'tool_call', id: 'a', name: 'Bash', input: unparsedInput('{"command": "ls') }]);
  const ran: string[] = [];
  const port: ModelPort = { limits: async () => ({ window: null, output: OUTPUT }), turn: (r, o) => (r.messages.length > 1 ? (async function* (): AsyncGenerator<TurnEvent> { yield { kind: 'answer', answer: { message: { role: 'assistant', parts: [{ type: 'text', text: 'ok' }] }, stop: 'done', refusal: '', usage: answer.usage } }; })() : (async function* (): AsyncGenerator<TurnEvent> { yield { kind: 'answer', answer }; })()) };
  const seen: AgentEvent[] = [];
  const loopTool = { name: 'Bash', description: 'run', inputSchema: tools[1]?.inputSchema ?? { type: 'object' as const, properties: {} }, input: z.object({ command: z.string() }), parallel: false, run: ({ command }: Record<string, unknown>) => { ran.push(String(command)); return { text: 'ran' }; } };
  for await (const ev of runLoop({ port, model: 'm', system: 's', tools: [loopTool], prompt: [{ type: 'text', text: 'go' }], maxTurns: 5, signal: new AbortController().signal, guard: () => ({ allow: true }), store: memoryStore(), scratch, sessionId: null, fork: false, taskId: null })) seen.push(ev);
  expect(ran).toEqual([]);
  const result = seen.find((e) => e.type === 'tool_result');
  expect(result).toMatchObject({ ok: false });
  expect(result?.type === 'tool_result' ? result.text : '').toContain('{"command": "ls');
});

test('an unknown tool name gets a did-you-mean in the answer to the model', async () => {
  const port: ModelPort = {
    limits: async () => ({ window: null, output: OUTPUT }),
    async *turn(r) {
      const parts = r.messages.length > 1 ? [{ type: 'text' as const, text: 'ok' }] : [{ type: 'tool_call' as const, id: 'x', name: 'Bsh', input: { command: 'ls' } }];
      yield { kind: 'answer', answer: { message: { role: 'assistant', parts }, stop: r.messages.length > 1 ? 'done' : 'tools', refusal: '', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } } };
    },
  };
  const seen: AgentEvent[] = [];
  const loopTool = { name: 'Bash', description: 'run', inputSchema: { type: 'object' as const, properties: {} }, input: z.record(z.string(), z.unknown()), parallel: false, run: () => ({ text: 'ran' }) };
  for await (const ev of runLoop({ port, model: 'm', system: 's', tools: [loopTool], prompt: [{ type: 'text', text: 'go' }], maxTurns: 5, signal: new AbortController().signal, guard: () => ({ allow: true }), store: memoryStore(), scratch, sessionId: null, fork: false, taskId: null })) seen.push(ev);
  const result = seen.find((e) => e.type === 'tool_result');
  expect(result?.type === 'tool_result' ? result.text : '').toContain('Did you mean "Bash"?');
});

test('names are repaired only when they spell the same tool', () => {
  const names = ['read_file', 'Bash', 'web_fetch'];
  expect(toolNameFor('ReadFile', names)).toBe('read_file');
  expect(toolNameFor('read-file', names)).toBe('read_file');
  expect(toolNameFor('BASH', names)).toBe('Bash');
  expect(toolNameFor('read_file_tool', names)).toBe('read_file');
  expect(toolNameFor('Bash" parameter="command"', names)).toBe('Bash');
  expect(toolNameFor('write_file', names)).toBeNull();
});

test('arguments are coerced only where the schema says so', () => {
  const schema = { ...tools[0]?.inputSchema };
  expect(argumentsOf('{"path":"20","limit":"20","all":"false"}', schema)).toEqual({ path: '20', limit: 20, all: false });
  expect(argumentsOf('"{\\"path\\":\\"a\\"}"', schema)).toEqual({ path: 'a' });
  expect(argumentsOf('{"limit":"2.5"}', schema)).toEqual({ limit: '2.5' });
  expect(argumentsOf('', schema)).toEqual({});
  expect(argumentsOf('[1]', schema)).toEqual(unparsedInput('[1]'));
});

test('calls written as text are recovered when the whole answer is calls, and prose stays prose', () => {
  expect(textToolCalls('<tool_call>\n{"name": "Bash", "arguments": {"command": "ls"}}\n</tool_call>\n<tool_call>{"name":"read_file","arguments":{"path":"a","limit":"3"}}</tool_call>', tools)).toEqual([{ name: 'Bash', input: { command: 'ls' } }, { name: 'read_file', input: { path: 'a', limit: 3 } }]);
  expect(textToolCalls('<function=Bash>\n<parameter=command>\nls -la\n</parameter>\n</function>', tools)).toEqual([{ name: 'Bash', input: { command: 'ls -la' } }]);
  expect(textToolCalls('<tool_call>\n<function=read_file>\n<parameter=path>\na.ts\n</parameter>\n<parameter=limit>\n5\n</parameter>\n</function>\n</tool_call>', tools)).toEqual([{ name: 'read_file', input: { path: 'a.ts', limit: 5 } }]);
  expect(textToolCalls('```json\n{"name": "Bash", "parameters": {"command": "pwd"}}\n```', tools)).toEqual([{ name: 'Bash', input: { command: 'pwd' } }]);
  expect(textToolCalls('[Bash]\n{"command": "pwd"}', tools)).toEqual([{ name: 'Bash', input: { command: 'pwd' } }]);
  expect(textToolCalls('{"name": "bash", "arguments": "{\\"command\\": \\"pwd\\"}"}', tools)).toEqual([{ name: 'Bash', input: { command: 'pwd' } }]);
  expect(textToolCalls('I will run this:\n<tool_call>{"name":"Bash","arguments":{"command":"ls"}}</tool_call>', tools)).toBeNull();
  expect(textToolCalls('<tool_call>{"name":"rm_everything","arguments":{}}</tool_call>', tools)).toBeNull();
  expect(textToolCalls('{"result": 1}', tools)).toBeNull();
});

test('a written call becomes a real call, and a server without tool support is asked again with tools in the prompt', async () => {
  const written = await answerOf(openaiChatTurn(fakeStreams([[chunk({ content: '<think>plan</think>\n<tool_call>{"name":"Bash","arguments":{"command":"ls"}}</tool_call>' }, 'stop')]]), request([]), OUTPUT, { compat: LOCAL }));
  expect(written.stop).toBe('tools');
  expect(written.message.parts).toMatchObject([{ type: 'tool_call', name: 'Bash', input: { command: 'ls' } }]);

  const seen: ChatBody[] = [];
  const refusing = fakeStreams([[chunk({ content: '<tool_call>{"name":"Bash","arguments":{"command":"ls"}}</tool_call>' }, 'stop')]], seen);
  const streams: ChatStreams = {
    stream: async (body, signal) => {
      if (body.tools) { seen.push(structuredClone(body)); throw Object.assign(new Error('400 registry.ollama.ai/library/gemma does not support tools'), { status: 400 }); }
      return refusing.stream(body, signal);
    },
  };
  const turns = openaiChatTurns(streams, LOCAL);
  const answer = await answerOf(turns(request(history), OUTPUT, unguarded, UNKNOWN_SHAPE));
  expect(answer.message.parts).toMatchObject([{ type: 'tool_call', name: 'Bash', input: { command: 'ls' } }]);
  const textual = seen[1];
  expect(textual?.tools).toBeUndefined();
  expect(textual?.messages[0]?.content).toContain('<tool_call>');
  expect(textual?.messages[2]).toEqual({ role: 'assistant', content: 'reading\n<tool_call>\n{"name":"read_file","arguments":{"path":"a.ts"}}\n</tool_call>\n<tool_call>\n{"name":"Bash","arguments":{"command": "ls}\n</tool_call>' });
  expect(textual?.messages[3]?.role).toBe('user');
  expect(textual?.messages[3]?.content).toContain('<tool_response>');
  await answerOf(turns(request(history), OUTPUT, unguarded, UNKNOWN_SHAPE));
  expect(seen.length).toBe(3);
  expect(seen[2]?.tools).toBeUndefined();
});

test('a cut answer stops for length and keeps its text, a filtered one is a refusal', async () => {
  const cut = await answerOf(openaiChatTurn(fakeStreams([[chunk({ content: '<tool_call>{"name":"Bash"' }, 'length')]]), request([]), OUTPUT, { compat: LOCAL }));
  expect(cut.stop).toBe('length');
  expect(cut.message.parts).toEqual([{ type: 'text', text: '<tool_call>{"name":"Bash"' }]);
  const filtered = await answerOf(openaiChatTurn(fakeStreams([[chunk({ content: '' }, 'content_filter')]]), request([]), OUTPUT, { compat: LOCAL }));
  expect(filtered.stop).toBe('refusal');
});

async function shownOf(events: AsyncIterable<TurnEvent>): Promise<{ drafted: string; thought: string; answer: Answer | null }> {
  const seen = { drafted: '', thought: '', answer: null as Answer | null };
  for await (const ev of events) {
    if (ev.kind === 'text' && ev.thinking) seen.thought += ev.text;
    else if (ev.kind === 'text') seen.drafted += ev.text;
    else if (ev.kind === 'answer') seen.answer = ev.answer;
  }
  return seen;
}

test('reasoning tags of a local model never reach the answer or the streamed text', async () => {
  const lone = await shownOf(openaiChatTurn(fakeStreams([[chunk({ reasoning: 'let me see' }), chunk({ content: '</' }), chunk({ content: 'think>\n\nDone: the price' }), chunk({ content: ' shows -$5.00.' }, 'stop')]]), request([]), OUTPUT, { compat: LOCAL }));
  expect(lone.answer?.message.parts).toEqual([{ type: 'text', text: 'Done: the price shows -$5.00.' }]);
  expect(lone.drafted).toBe('Done: the price shows -$5.00.');
  expect(lone.thought).toBe('let me see');

  const inline = await shownOf(openaiChatTurn(fakeStreams([[chunk({ content: '<thi' }), chunk({ content: 'nk>plan the fix</th' }), chunk({ content: 'ink>Fixed.' }, 'stop')]]), request([]), OUTPUT, { compat: LOCAL }));
  expect(inline.answer?.message.parts).toEqual([{ type: 'text', text: 'Fixed.' }]);
  expect(inline.drafted).toBe('Fixed.');
  expect(inline.thought).toBe('plan the fix');

  const plain = await shownOf(openaiChatTurn(fakeStreams([[chunk({ content: 'a < b' }), chunk({ content: ' holds' }, 'stop')]]), request([]), OUTPUT, { compat: LOCAL }));
  expect(plain.answer?.message.parts).toEqual([{ type: 'text', text: 'a < b holds' }]);
  expect(plain.drafted).toBe('a < b holds');
});
