import { afterAll, afterEach, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { anthropicApi } from '../src/agents/anthropicApi.js';
import { anthropicTurn, THINKING_BINDING_BETA } from '../src/agents/anthropicTurn.js';
import { modelPort } from '../src/agents/modelPort.js';
import { captureFile } from '../src/agents/requestCapture.js';
import { MIN_WINDOW_TOKENS, PRUNED_MARK, SUMMARY_PREFIX, SUMMARY_SYSTEM } from '../src/agents/adapters/duckdock/compaction.js';
import { runLoop, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { memoryStore, type SessionStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { ModelPort } from '../src/agents/adapters/duckdock/transcript.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';
import { setSetting } from '../src/db.js';
import { scriptedModel, type FakeTurn, type Received, type ScriptedModel } from './kit/model.js';

const scratch = mkdtempSync(join(tmpdir(), 'duckdock-scratch-'));
afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });

const CLAUDE = 'claude-opus-5-5';
const TURNS = 10;
const WINDOW = MIN_WINDOW_TOKENS;
const NEAR_CEILING = 17_000;
const FILE_TEXT = 'x'.repeat(20_000);
const NOTE = 'n'.repeat(4000);
const BINDING_ERROR = 'messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to "drop_block".';
const thought = (n: number) => ({ text: `Thought ${n}.`, signature: `sig-${n}` });
const read = (id: string): FakeTurn['calls'] => [{ id, name: 'Read', args: JSON.stringify({ path: `${id}.ts` }) }];

let server: ScriptedModel | null = null;
afterEach(() => { server?.stop(); server = null; setSetting('model_request_capture', 'off'); });

const reader: LoopTool = {
  name: 'Read', description: 'Read a file.', parallel: true,
  inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  input: z.object({ path: z.string() }),
  run: () => ({ text: FILE_TEXT }),
};

function firstParty(url: string, window: number | null = null): ModelPort {
  const client = new Anthropic({ baseURL: url, apiKey: 'test', maxRetries: 0 });
  const port = modelPort({ baseUrl: url }, (request, output, quiet, shape) => anthropicTurn(client, request, output, quiet, { ...shape, provider: 'anthropic' }));
  return { ...port, limits: async () => ({ window, output: 1000 }) };
}

async function run(port: ModelPort, store: SessionStore, sessionId: string | null = null): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  for await (const ev of runLoop({ port, model: CLAUDE, system: 'You are a coding agent.', tools: [reader], prompt: [{ type: 'text', text: 'Read the files.' }], maxTurns: TURNS, signal: new AbortController().signal, guard: () => ({ allow: true }), store, scratch, sessionId, fork: false, taskId: null })) events.push(ev);
  return events;
}

const block = z.looseObject({ type: z.string(), text: z.string().optional(), content: z.unknown().optional() });
const messagesOf = (r: Received | undefined) => z.array(z.object({ role: z.string(), content: z.array(block) })).parse(r?.body.messages);
const withoutMarkers = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutMarkers);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'cache_control').map(([key, v]) => [key, withoutMarkers(v)]));
};
const thinkingCount = (r: Received | undefined) => messagesOf(r).flatMap((m) => m.content).filter((b) => b.type === 'thinking').length;
const sessionOf = (events: AgentEvent[]) => events.flatMap((e) => (e.type === 'started' ? [e.sessionId] : []))[0] ?? '';
const bindingOf = (r: Received | undefined) => z.object({ block_binding: z.object({ prefix_mismatch_behavior: z.string() }).optional() }).optional().parse(r?.body.thinking)?.block_binding?.prefix_mismatch_behavior;
const mainRequests = (s: ScriptedModel) => s.requests.filter((r) => !JSON.stringify(r.body.system).includes(SUMMARY_SYSTEM));

test('compaction summarises without editing a turn: the task stays, the account follows it, kept turns go without thinking, and the next request only appends', async () => {
  server = scriptedModel([
    { thinking: thought(1), calls: read('a'), input: 100 },
    { thinking: thought(2), calls: read('b'), input: 100 },
    { thinking: thought(3), calls: read('c'), input: NEAR_CEILING },
    { text: 'Goal: read the files. Done: read a.' },
    { thinking: thought(5), calls: read('d'), input: 9000 },
    { thinking: thought(6), text: 'All read.', input: 9500 },
  ]);
  const store = memoryStore();
  const events = await run(firstParty(server.url, WINDOW), store);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
  const [first, , , compacted, next] = mainRequests(server);
  const after = messagesOf(compacted);
  expect(withoutMarkers(after[0])).toEqual(withoutMarkers(messagesOf(first)[0]));
  expect(after[1]?.role).toBe('user');
  expect(after[1]?.content[0]?.text?.startsWith(SUMMARY_PREFIX)).toBe(true);
  expect(thinkingCount(compacted)).toBe(0);
  expect(JSON.stringify(after)).not.toContain('cleared');
  expect(JSON.stringify(after)).toContain('c.ts');
  expect(JSON.stringify(withoutMarkers(messagesOf(next).slice(0, after.length)))).toBe(JSON.stringify(withoutMarkers(after)));
  expect(thinkingCount(next)).toBe(1);
  const stripped = (store.read(sessionOf(events)) ?? []).reduce((n, e) => n + (e.kind === 'compaction' ? e.stripped : 0), 0);
  expect(stripped).toBe(2);
});

test('the cheap stage edits no turn that thinking is bound to: turns after the first cut go without thinking, the cut is recorded with what it stripped, and the next request only appends', async () => {
  server = scriptedModel([
    { thinking: thought(1), calls: read('a'), input: 100 },
    { thinking: thought(2), calls: read('b'), input: 100 },
    { thinking: thought(3), text: NOTE, calls: read('c'), input: NEAR_CEILING },
    { thinking: thought(4), calls: read('d'), input: 6000 },
    { thinking: thought(5), text: 'All read.', input: 6500 },
  ]);
  const store = memoryStore();
  const events = await run(firstParty(server.url, WINDOW), store);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
  expect(server.requests.filter((r) => JSON.stringify(r.body.system).includes(SUMMARY_SYSTEM))).toHaveLength(0);
  expect(events.filter((e) => e.type === 'compacted').map((e) => (e.type === 'compacted' ? e.how : ''))).toEqual(['pruned']);
  const [first, , before, cut, next] = mainRequests(server);
  const after = messagesOf(cut);
  const firstCut = after.findIndex((m) => JSON.stringify(m.content).includes(PRUNED_MARK));
  expect(firstCut).toBeGreaterThan(0);
  expect(withoutMarkers(after.slice(0, firstCut))).toEqual(withoutMarkers(messagesOf(before).slice(0, firstCut)));
  expect(after.slice(firstCut + 1).flatMap((m) => m.content).filter((b) => b.type === 'thinking')).toHaveLength(0);
  expect(withoutMarkers(after[0])).toEqual(withoutMarkers(messagesOf(first)[0]));
  expect(JSON.stringify(withoutMarkers(messagesOf(next).slice(0, after.length)))).toBe(JSON.stringify(withoutMarkers(after)));
  const entry = (store.read(sessionOf(events)) ?? []).findLast((e) => e.kind === 'compaction');
  expect(entry?.kind === 'compaction' && entry.stripped).toBeGreaterThan(0);
});

test('the binding check goes out on every request to a first-party Claude model, without the setting that changes it', async () => {
  server = scriptedModel([{ thinking: thought(1), text: 'Done.' }]);
  await run(firstParty(server.url), memoryStore());
  expect(server.requests.map((r) => r.beta)).toEqual([THINKING_BINDING_BETA]);
  expect(bindingOf(server.requests[0])).toBeUndefined();
});

test('a connection that is not first-party gets no binding header', async () => {
  server = scriptedModel([{ text: 'Done.' }]);
  await run(anthropicApi.port({ auth: 'endpoint', secret: '', base_url: server.url }), memoryStore());
  expect(server.requests.map((r) => r.beta)).toEqual([null]);
});

test('thinking the API reports as invalid or dropped is kept in the session once per block and told to the run', async () => {
  const lost = { type: 'thinking_mismatch_allowed', path: 'messages.1.content.0', reason: 'prefix_binding_mismatch' };
  server = scriptedModel([
    { thinking: thought(1), calls: read('a') },
    { thinking: thought(2), calls: read('b'), transformations: [lost] },
    { text: 'Done.', transformations: [lost] },
  ]);
  const store = memoryStore();
  const events = await run(firstParty(server.url), store);
  expect(events.filter((e) => e.type === 'thinking_lost')).toEqual([{ type: 'thinking_lost', blocks: 1, reason: 'prefix_binding_mismatch', fallback: false }]);
  const recorded = (store.read(sessionOf(events)) ?? []).flatMap((e) => (e.kind === 'binding' ? [e] : []));
  expect(recorded).toHaveLength(1);
  expect(recorded[0]).toMatchObject({ drop: false, turn: 2, lost: [{ type: 'thinking_mismatch_allowed', reason: 'prefix_binding_mismatch' }] });
});

test('a binding 400 is sent again once with drop_block, and the session keeps dropping from then on', async () => {
  server = scriptedModel([
    { thinking: thought(1), calls: read('a') },
    { fail: { status: 400, type: 'invalid_request_error', message: BINDING_ERROR } },
    { thinking: thought(3), text: 'Done.' },
    { thinking: thought(4), text: 'Done again.' },
  ]);
  const store = memoryStore();
  const events = await run(firstParty(server.url), store);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
  expect(events.filter((e) => e.type === 'thinking_lost')).toEqual([{ type: 'thinking_lost', blocks: 0, reason: 'prefix_binding_mismatch', fallback: true }]);
  expect(server.requests.map(bindingOf)).toEqual([undefined, undefined, 'drop_block']);
  await run(firstParty(server.url), store, sessionOf(events));
  expect(bindingOf(server.requests[3])).toBe('drop_block');
});

test('a second binding 400 ends the run instead of trying again', async () => {
  const refused = { fail: { status: 400, type: 'invalid_request_error', message: BINDING_ERROR } };
  server = scriptedModel([{ thinking: thought(1), calls: read('a') }, refused, refused, { text: 'never' }]);
  const events = await run(firstParty(server.url), memoryStore());
  expect(events.at(-1)).toMatchObject({ type: 'finished', ok: false, kind: 'thinking_binding' });
  expect(server.requests).toHaveLength(3);
});

test('with the debug setting on, every request body of a session is written to its capture file with keys hidden', async () => {
  const key = `sk-ant-api03-${'k'.repeat(40)}`;
  server = scriptedModel([{ calls: read('a') }, { text: 'Done.' }]);
  setSetting('model_request_capture', 'on');
  const store = memoryStore();
  const events: AgentEvent[] = [];
  const port = anthropicApi.port({ auth: 'endpoint', secret: '', base_url: server.url });
  for await (const ev of runLoop({ port, model: CLAUDE, system: 'You are a coding agent.', tools: [reader], prompt: [{ type: 'text', text: `Use ${key} to read.` }], maxTurns: TURNS, signal: new AbortController().signal, guard: () => ({ allow: true }), store, scratch, sessionId: null, fork: false, taskId: null })) events.push(ev);
  const file = captureFile(sessionOf(events));
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  expect(lines).toHaveLength(2);
  expect(lines.join('')).not.toContain(key);
  expect(z.object({ model: z.string(), messages: z.array(z.unknown()) }).parse(JSON.parse(lines[1] ?? '')).messages).toHaveLength(3);
  rmSync(file);
});

test('with the debug setting off, nothing is captured', async () => {
  server = scriptedModel([{ text: 'Done.' }]);
  const events = await run(anthropicApi.port({ auth: 'endpoint', secret: '', base_url: server.url }), memoryStore());
  expect(existsSync(captureFile(sessionOf(events)))).toBe(false);
});
