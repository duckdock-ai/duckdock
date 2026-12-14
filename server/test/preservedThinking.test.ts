import { afterAll, afterEach, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { anthropicApi } from '../src/agents/anthropicApi.js';
import { runLoop, WITHDRAWN_TOOL, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { dbSessionStore } from '../src/agents/adapters/duckdock/dbSessionStore.js';
import { memoryStore, type SessionStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';
import { scriptedModel, type FakeTurn, type Received, type ScriptedModel } from './fakeTurns.js';

const scratch = mkdtempSync(join(tmpdir(), 'duckdock-scratch-'));
afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });

const TURNS = 10;
const THOUGHT = { text: 'The file is small, one read is enough.', signature: 'sig-first-run' };
const pathInput = { type: 'object' as const, properties: { path: { type: 'string' } }, required: ['path'], additionalProperties: false };
const fileTool = (name: string, description: string): LoopTool => ({
  name, description, parallel: true, inputSchema: pathInput, input: z.object({ path: z.string() }),
  run: ({ path }) => ({ text: `${name} did ${String(path)}` }),
});

let server: ScriptedModel | null = null;
afterEach(() => { server?.stop(); server = null; });

async function run(store: SessionStore, tools: LoopTool[], sessionId: string | null, fork = false): Promise<AgentEvent[]> {
  if (!server) throw new Error('no server');
  const events: AgentEvent[] = [];
  const port = anthropicApi.port({ auth: 'endpoint', secret: '', base_url: server.url });
  for await (const ev of runLoop({ port, model: 'm', system: 'You are a coding agent.', tools, prompt: [{ type: 'text', text: 'Look at a.ts.' }], maxTurns: TURNS, signal: new AbortController().signal, guard: () => ({ allow: true }), store, scratch, sessionId, fork, taskId: null })) events.push(ev);
  return events;
}

const sessionOf = (events: AgentEvent[]): string => events.flatMap((e) => (e.type === 'started' ? [e.sessionId] : []))[0] ?? '';
const withoutMarkers = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutMarkers);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'cache_control').map(([key, v]) => [key, withoutMarkers(v)]));
};
const toolsOf = (request: Received | undefined): unknown => withoutMarkers(request?.body.tools);
const namesOf = (request: Received | undefined): string[] => z.array(z.object({ name: z.string() })).parse(request?.body.tools).map((t) => t.name);
const thinkingIn = (request: Received | undefined): unknown[] => z.array(z.object({ content: z.array(z.looseObject({ type: z.string() })) })).parse(request?.body.messages).flatMap((m) => m.content.filter((b) => b.type === 'thinking'));

const firstRun: FakeTurn[] = [{ thinking: THOUGHT, text: 'Read it, all fine.' }];

test('a resumed session sends the tools it first declared, word for word, and its thinking with them', async () => {
  server = scriptedModel([...firstRun, { text: 'Done again.' }]);
  const store = memoryStore();
  const first = await run(store, [fileTool('Read', 'Read a file.'), fileTool('Write', 'Write a file.')], null);
  await run(store, [fileTool('Read', 'Read a file, now with line numbers.'), fileTool('Write', 'Write a file.')], sessionOf(first));
  const [before, after] = server.requests;
  expect(toolsOf(after)).toEqual(toolsOf(before));
  expect(thinkingIn(after)).toEqual([{ type: 'thinking', thinking: THOUGHT.text, signature: THOUGHT.signature }]);
});

test('the stored session keeps every key of a tool schema, so a resume after a restart sends the same tools', async () => {
  server = scriptedModel([...firstRun, { text: 'Done again.' }]);
  const first = await run(dbSessionStore, [fileTool('Read', 'Read a file.')], null);
  await run(dbSessionStore, [fileTool('Read', 'Read a file, now with line numbers.')], sessionOf(first));
  const [before, after] = server.requests;
  expect(toolsOf(after)).toEqual(toolsOf(before));
  expect(JSON.stringify(after?.body.tools)).toContain('additionalProperties');
  dbSessionStore.drop(sessionOf(first));
});

test('a tool missing from a later run stays declared, and calling it answers that it is not available', async () => {
  server = scriptedModel([...firstRun, { calls: [{ id: 'call_w', name: 'Write', args: '{"path":"a.ts"}' }] }, { text: 'Left it as it is.' }]);
  const store = memoryStore();
  const first = await run(store, [fileTool('Read', 'Read a file.'), fileTool('Write', 'Write a file.')], null);
  const later = await run(store, [fileTool('Read', 'Read a file.')], sessionOf(first));
  const [before, after] = server.requests;
  expect(toolsOf(after)).toEqual(toolsOf(before));
  expect(later.find((e) => e.type === 'tool_result')).toMatchObject({ ok: false, text: WITHDRAWN_TOOL, id: 'call_w' });
  expect(later.at(-1)).toEqual({ type: 'finished', ok: true });
});

test('a tool new in a later run joins after the declared ones, and a fork keeps the whole set', async () => {
  server = scriptedModel([...firstRun, { text: 'Searched.' }, { text: 'Reviewed.' }]);
  const store = memoryStore();
  const first = await run(store, [fileTool('Read', 'Read a file.'), fileTool('Write', 'Write a file.')], null);
  await run(store, [fileTool('Grep', 'Search files.'), fileTool('Read', 'Read a file.'), fileTool('Write', 'Write a file.')], sessionOf(first));
  await run(store, [fileTool('Read', 'Read a file.')], sessionOf(first), true);
  expect(server.requests.map(namesOf)).toEqual([['Read', 'Write'], ['Read', 'Write', 'Grep'], ['Read', 'Write', 'Grep']]);
});
