import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { CALL_TOOL, SEARCH_TOOL } from '../src/agents/adapters/duckdock/deferral.js';
import { runLoop, type LoopSpec, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { nativeTool } from '../src/agents/adapters/duckdock/runtime.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { Answer, Message, ModelPort, Part, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';

const scratch = mkdtempSync(join(tmpdir(), 'duckdock-deferral-'));
afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });

const TOKENS = { input: 100, output: 20, cacheRead: 40, cacheWrite: 0 };
const says = (text: string): Answer => ({ message: { role: 'assistant', parts: [{ type: 'text', text }] }, stop: 'done', refusal: '', usage: TOKENS });
const calls = (...list: [string, Record<string, unknown>][]): Answer => ({
  message: { role: 'assistant', parts: list.map(([name, input], i): Part => ({ type: 'tool_call', id: `c${i}`, name, input })) }, stop: 'tools', refusal: '', usage: TOKENS,
});

function fakePort(scripts: ((messages: Message[]) => Answer)[], seen: TurnRequest[]): ModelPort {
  let at = 0;
  return {
    limits: async () => ({ window: null, output: 1000 }),
    async *turn(request) {
      seen.push({ ...request, messages: structuredClone(request.messages) });
      const script = scripts[Math.min(at++, scripts.length - 1)];
      if (!script) throw new Error('no script');
      yield { kind: 'answer', answer: script(request.messages) };
    },
  };
}

const ISSUE_SCHEMA = { type: 'object' as const, properties: { title: { type: 'string' }, count: { type: 'integer' } }, required: ['title'] };
const ran: string[] = [];
const coreRead: LoopTool = {
  name: 'Read', description: 'Read a file', parallel: true, input: z.object({ path: z.string() }),
  inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  run: ({ path }) => ({ text: `body of ${String(path)}` }),
};
const createIssue: LoopTool = {
  name: 'mcp__tracker__create_issue', guardName: 'mcp__tracker__create_issue', description: 'Open a new issue in the tracker', parallel: false, deferred: true,
  input: z.object({ title: z.string(), count: z.number().int().optional() }), inputSchema: ISSUE_SCHEMA,
  run: (input) => { ran.push(JSON.stringify(input)); return { text: `opened ${String(input.title)}` }; },
};
const listPages: LoopTool = {
  name: 'mcp__wiki__list_pages', description: 'List the pages of the wiki', parallel: true, deferred: true,
  input: z.record(z.string(), z.unknown()), inputSchema: { type: 'object', properties: {} },
  run: () => ({ text: 'pages' }),
};

function specOf(port: ModelPort, tools: LoopTool[], guarded: string[] = []): LoopSpec {
  return {
    port, model: 'm', system: 'sys', tools, prompt: [{ type: 'text', text: 'go' }], maxTurns: 10, signal: new AbortController().signal,
    guard: (name) => { guarded.push(name); return { allow: true }; }, store: memoryStore(), scratch, sessionId: null, fork: false, taskId: 't',
  };
}
async function eventsOf(spec: LoopSpec): Promise<AgentEvent[]> {
  const all: AgentEvent[] = [];
  for await (const ev of runLoop(spec)) all.push(ev);
  return all;
}
const resultsOf = (request: TurnRequest | undefined) => request?.messages.at(-1)?.parts.flatMap((p) => (p.type === 'tool_result' ? [p.text] : [])) ?? [];

test('a deferred tool is named, not declared, and the tool list stays the same bytes for the whole run', async () => {
  const seen: TurnRequest[] = [];
  const port = fakePort([() => calls([SEARCH_TOOL, { query: 'select:mcp__tracker__create_issue' }]), () => calls([CALL_TOOL, { name: 'mcp__tracker__create_issue', input: { title: 'Broken' } }]), () => says('done')], seen);
  await eventsOf(specOf(port, [coreRead, createIssue, listPages]));
  const first = seen[0]?.tools ?? [];
  expect(first.map((d) => d.name)).toEqual(['Read', SEARCH_TOOL, CALL_TOOL]);
  const search = first.find((d) => d.name === SEARCH_TOOL);
  expect(search?.description).toContain('mcp__tracker__create_issue');
  expect(search?.description).toContain('mcp__wiki__list_pages');
  expect(JSON.stringify(first)).not.toContain('Open a new issue');
  for (const request of seen) expect(JSON.stringify(request.tools)).toBe(JSON.stringify(first));
});

test('the search answers with the whole definition, and the call runs the hidden tool through the guard under its real name', async () => {
  ran.length = 0;
  const seen: TurnRequest[] = [];
  const guarded: string[] = [];
  const port = fakePort([() => calls([SEARCH_TOOL, { query: 'tracker issue' }]), () => calls([CALL_TOOL, { name: 'mcp__tracker__create_issue', input: { title: 'Broken', count: '2' } }]), () => says('done')], seen);
  const events = await eventsOf(specOf(port, [coreRead, createIssue, listPages], guarded));
  const [found] = resultsOf(seen[1]);
  expect(found).toContain('mcp__tracker__create_issue');
  expect(found).toContain('Open a new issue in the tracker');
  expect(found).toContain(JSON.stringify(ISSUE_SCHEMA));
  expect(found).not.toContain('mcp__wiki__list_pages');
  expect(resultsOf(seen[2])).toEqual(['opened Broken']);
  expect(ran).toEqual([JSON.stringify({ title: 'Broken', count: 2 })]);
  expect(guarded).toEqual([SEARCH_TOOL, 'mcp__tracker__create_issue']);
  expect(events.filter((e) => e.type === 'tool_call').map((e) => e.type === 'tool_call' && e.name)).toEqual([SEARCH_TOOL, 'mcp__tracker__create_issue']);
});

test('an unknown name and bad arguments each answer how to go on, and nothing runs', async () => {
  ran.length = 0;
  const seen: TurnRequest[] = [];
  const port = fakePort([
    () => calls([CALL_TOOL, { name: 'mcp__nowhere__x', input: {} }]),
    () => calls([CALL_TOOL, { name: 'mcp__tracker__create_issue', input: { count: 1 } }]),
    () => says('done'),
  ], seen);
  await eventsOf(specOf(port, [coreRead, createIssue]));
  expect(resultsOf(seen[1])[0]).toContain(SEARCH_TOOL);
  expect(resultsOf(seen[2])[0]).toContain('Invalid arguments');
  expect(ran).toEqual([]);
});

test('a hidden tool called by its own name, as a model that knows it from the brief does, runs through the guard', async () => {
  ran.length = 0;
  const seen: TurnRequest[] = [];
  const port = fakePort([
    () => calls(['mcp__tracker__create_issue', { title: 'x' }]),
    () => says('done'),
  ], seen);
  await eventsOf(specOf(port, [coreRead, createIssue]));
  expect(ran.length).toBe(1);
});

test('a run with nothing deferred gets no search and no call tool', async () => {
  const seen: TurnRequest[] = [];
  await eventsOf(specOf(fakePort([() => says('done')], seen), [coreRead]));
  expect(seen[0]?.tools.map((d) => d.name)).toEqual(['Read']);
});

test('a DuckDock tool the working set does not load at start is deferred, a loaded one is not', () => {
  const base = { description: 'd', inputSchema: { type: 'object' as const, properties: {} }, run: () => '' };
  expect(nativeTool({ ...base, name: 'diagram_save', loaded: false }).deferred).toBe(true);
  expect(nativeTool({ ...base, name: 'report_result', loaded: true }).deferred).toBe(false);
  expect(nativeTool({ ...base, name: 'here_tool' }).deferred).toBe(false);
});
