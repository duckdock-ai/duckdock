import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import OpenAI from 'openai';
import { z } from 'zod';
import { anthropicApi } from '../src/agents/anthropicApi.js';
import { openaiTurn } from '../src/agents/openaiTurn.js';
import { openaiChatApi } from '../src/agents/openaiChatApi.js';
import { checkConnection, connectionEnv, runtimesOf } from '../src/agents/connections.js';
import { CONTINUE_AFTER_CUT, runLoop, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { contextOf, memoryStore, type SessionStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { ModelPort } from '../src/agents/adapters/duckdock/transcript.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';
import { createConnection, deleteConnection, getConnection } from '../src/db.js';
import { m } from '../src/platform/i18n.js';
import { scriptedModel, type FakeTurn, type Protocol, type Received, type ScriptedModel } from './fakeTurns.js';

const scratch = mkdtempSync(join(tmpdir(), 'duckdock-scratch-'));
afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });

const OUTPUT = 1000;
const TURNS = 10;
const SYSTEM = 'You are a coding agent.';
const PROTOCOLS: Protocol[] = ['anthropic', 'responses', 'chat'];

function portFor(protocol: Protocol, url: string): ModelPort {
  if (protocol === 'anthropic') return anthropicApi.port({ auth: 'endpoint', secret: '', base_url: url });
  if (protocol === 'chat') return openaiChatApi.port({ auth: 'endpoint', secret: '', base_url: `${url}/v1` });
  const client = new OpenAI({ baseURL: `${url}/v1`, apiKey: 'test' });
  return { limits: async () => ({ window: null, output: OUTPUT }), turn: (request, output) => openaiTurn(client, request, output) };
}

const read: LoopTool = {
  name: 'Read', description: 'Read a file.', parallel: true,
  inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  input: z.object({ path: z.string() }),
  run: ({ path }) => ({ text: `body of ${String(path)}` }),
};

async function run(protocol: Protocol, server: ScriptedModel, store: SessionStore, signal = new AbortController().signal): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  for await (const ev of runLoop({ port: portFor(protocol, server.url), model: 'm', system: SYSTEM, tools: [read], prompt: [{ type: 'text', text: 'Read a.ts and b.ts.' }], maxTurns: TURNS, signal, guard: () => ({ allow: true }), store, scratch, sessionId: null, fork: false, taskId: null })) events.push(ev);
  return events;
}

const withoutMarkers = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutMarkers);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'cache_control').map(([key, v]) => [key, withoutMarkers(v)]));
};
const historyOf = (r: Received): unknown[] => {
  const list = r.protocol === 'responses' ? r.body.input : r.body.messages;
  return Array.isArray(list) ? list.map(withoutMarkers) : [];
};
const headOf = (r: Received) => JSON.stringify({ system: r.body.system ?? r.body.instructions, tools: r.body.tools });
const resultsIn = (r: Received | undefined): string[] => JSON.stringify(r?.body ?? {}).match(/body of [ab]\.ts/g) ?? [];

const script: FakeTurn[] = [
  { text: 'Reading both.', calls: [{ id: 'call_a', name: 'Read', args: '{"path":"a.ts"}' }, { id: 'call_b', name: 'Read', args: '{"path":"b.ts"}' }], input: 120, cached: 0 },
  { text: 'The first part of a long answer', cut: true, input: 200, cached: 120 },
  { text: 'and the rest of it.', input: 260, cached: 200 },
];

let server: ScriptedModel | null = null;
afterEach(() => { server?.stop(); server = null; });

describe.each(PROTOCOLS)('the loop over %s server-sent events', (protocol) => {
  test('runs parallel calls, continues a cut answer and keeps the prompt prefix byte-stable', async () => {
    server = scriptedModel(script);
    const store = memoryStore();
    const events = await run(protocol, server, store);
    expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
    expect(events.filter((e) => e.type === 'tool_call').map((e) => (e.type === 'tool_call' ? [e.id, e.input] : []))).toEqual([['call_a', { path: 'a.ts' }], ['call_b', { path: 'b.ts' }]]);
    expect(events.filter((e) => e.type === 'tool_result').map((e) => (e.type === 'tool_result' ? e.text : ''))).toEqual(['body of a.ts', 'body of b.ts']);

    const [first, second, third] = server.requests;
    expect(server.requests.length).toBe(3);
    const sessionId = events.flatMap((e) => (e.type === 'started' ? [e.sessionId] : []))[0];
    const keyed = protocol === 'responses' ? sessionId : undefined;
    expect(server.requests.map((r) => r.body.prompt_cache_key)).toEqual([keyed, keyed, keyed]);
    expect(Object.fromEntries(Object.entries(first?.body ?? {}).filter(([key]) => key !== 'prompt_cache_key'))).toMatchSnapshot();
    expect(resultsIn(second)).toEqual(['body of a.ts', 'body of b.ts']);
    expect(JSON.stringify(third?.body)).toContain(CONTINUE_AFTER_CUT);

    for (const [at, request] of server.requests.entries()) {
      const before = server.requests[at - 1];
      if (!before) continue;
      expect(headOf(request)).toBe(headOf(before));
      const earlier = historyOf(before);
      expect(JSON.stringify(historyOf(request).slice(0, earlier.length))).toBe(JSON.stringify(earlier));
    }
    const pulses = events.flatMap((e) => (e.type === 'pulse' ? [e.pulse] : []));
    expect(pulses.at(-1)).toMatchObject({ cacheRead: 320 });
  });

  test('stops mid-stream when the run is cancelled and leaves no call without its answer', async () => {
    server = scriptedModel([{ text: 'never finished', hold: true }]);
    const abort = new AbortController();
    const store = memoryStore();
    const running = run(protocol, server, store, abort.signal);
    await server.arrived(1);
    abort.abort();
    const events = await running;
    expect(events.at(-1)).toEqual({ type: 'finished', ok: false, error: m().runStopped });
    expect(server.requests.length).toBe(1);
    const started = events.find((e) => e.type === 'started');
    const entries = started?.type === 'started' ? store.read(started.sessionId) ?? [] : [];
    expect(contextOf(entries).map((message) => message.role)).toEqual(['user']);
  });
});

test('a DuckDock connection to an OpenAI-compatible address serves only DuckDock and is checked by a real answer', async () => {
  server = scriptedModel([{ text: 'OK' }]);
  const { id } = createConnection({ name: 'Local', runtime: 'duckdock', auth: 'endpoint', base_url: `${server.url}/v1`, models: 'm', provider: 'openai-compatible' });
  try {
    const connection = getConnection(id);
    if (!connection) throw new Error('no connection');
    expect(runtimesOf(connection)).toEqual(['duckdock']);
    expect(connectionEnv(connection)).toEqual({});
    const checked = await checkConnection(id);
    expect(checked).toMatchObject({ ok: 1, reason: '' });
    expect(server.requests.map((r) => r.body)).toEqual([{ model: 'm', messages: [{ role: 'system', content: 'Answer briefly.' }, { role: 'user', content: 'Reply with the single word OK.' }] }]);
  } finally { deleteConnection(id); }
});
