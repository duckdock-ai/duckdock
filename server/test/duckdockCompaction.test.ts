import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { ceilingOf, compactionDue, MIN_WINDOW_TOKENS, PRUNED_MARK, SUMMARY_PREFIX, SUMMARY_SYSTEM } from '../src/agents/adapters/duckdock/compaction.js';
import { runLoop, type LoopSpec, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { contextOf, memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { Answer, ModelPort, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';

const scratch = mkdtempSync(join(tmpdir(), 'duckdock-scratch-'));
afterAll(() => { rmSync(scratch, { recursive: true, force: true }); });

const WINDOW = MIN_WINDOW_TOKENS;
const NEAR_CEILING = 17_000;
const BIG_WINDOW = 200_000;
const BIG = 'x'.repeat(30_000);
const LONG_TEXT = 'y'.repeat(12_000);
const WIDE_LINES = 1800;
const WIDE_TEXT = Array.from({ length: WIDE_LINES }, (_, i) => `note ${i}: read part ${i}`).join('\n');
const NOTE_TEXT = 'w'.repeat(4000);
const MEDIUM = 'z'.repeat(15_000);
const usage = (input: number) => ({ input, output: 10, cacheRead: 0, cacheWrite: 0 });
const callsAnswer = (ids: string[], input: number, text = ''): Answer => ({ message: { role: 'assistant', parts: [...(text ? [{ type: 'text' as const, text }] : []), ...ids.map((id) => ({ type: 'tool_call' as const, id, name: 'Read', input: { path: id } }))] }, stop: 'tools', refusal: '', usage: usage(input) });
const callAnswer = (id: string, input: number, text = ''): Answer => callsAnswer([id], input, text);
const doneAnswer = (input: number): Answer => ({ message: { role: 'assistant', parts: [{ type: 'text', text: 'finished' }] }, stop: 'done', refusal: '', usage: usage(input) });
const summaryAnswer: Answer = { message: { role: 'assistant', parts: [{ type: 'text', text: 'Goal: read files. Done: read a, b.' }] }, stop: 'done', refusal: '', usage: usage(1) };

interface Fake { port: ModelPort; main: TurnRequest[]; summaries: TurnRequest[] }
function fake(window: number | null, script: (n: number) => Answer | Error): Fake {
  const main: TurnRequest[] = [];
  const summaries: TurnRequest[] = [];
  return {
    main, summaries,
    port: {
      limits: async () => ({ window, output: 1000 }),
      async *turn(request) {
        const copy = { ...request, messages: structuredClone(request.messages) };
        if (request.system === SUMMARY_SYSTEM) { summaries.push(copy); yield { kind: 'answer', answer: summaryAnswer }; return; }
        main.push(copy);
        const next = script(main.length);
        if (next instanceof Error) throw next;
        yield { kind: 'answer', answer: next };
      },
    },
  };
}
const reader = (text: string): LoopTool => ({ name: 'Read', description: 'read', parallel: true, inputSchema: { type: 'object', properties: { path: { type: 'string' } } }, input: z.object({ path: z.string() }), run: () => ({ text }) });
function specOf(port: ModelPort, tool: LoopTool, store = memoryStore()): LoopSpec {
  return { port, model: 'm', system: 's', tools: [tool], prompt: [{ type: 'text', text: 'the task' }], maxTurns: 10, signal: new AbortController().signal, guard: () => ({ allow: true }), store, scratch, sessionId: null, fork: false, taskId: null };
}
async function eventsOf(spec: LoopSpec): Promise<AgentEvent[]> {
  const all: AgentEvent[] = [];
  for await (const ev of runLoop(spec)) all.push(ev);
  return all;
}

test('the ceiling leaves room for the answer the way the references set it', () => {
  expect(ceilingOf(BIG_WINDOW)).toBe(170_000);
  expect(ceilingOf(WINDOW)).toBe(16_384);
  expect(compactionDue(16_384, WINDOW)).toBe(true);
  expect(compactionDue(16_383, WINDOW)).toBe(false);
  expect(compactionDue(1_000_000, null)).toBe(false);
});

test('near the window old tool results are cut first, without a model call, when that is enough', async () => {
  const { port, main, summaries } = fake(WINDOW, (n) => (n === 1 ? callsAnswer(['a1', 'a2'], 100) : n === 2 ? callAnswer('b', NEAR_CEILING, NOTE_TEXT) : doneAnswer(100)));
  const byPath: LoopTool = { ...reader(''), run: ({ path }) => ({ text: path === 'b' ? MEDIUM : BIG }) };
  const events = await eventsOf(specOf(port, byPath));
  expect(summaries).toHaveLength(0);
  expect(events.find((e) => e.type === 'compacted')).toMatchObject({ type: 'compacted', before: NEAR_CEILING, how: 'pruned' });
  const results = main[2]?.messages.flatMap((msg) => msg.parts.flatMap((p) => (p.type === 'tool_result' ? [p] : []))) ?? [];
  expect(results.map((r) => [r.id, r.text.startsWith(PRUNED_MARK)])).toEqual([['a1', true], ['a2', true], ['b', false]]);
  const file = /full text is in (\S+):/.exec(results[0]?.text ?? '')?.[1] ?? '';
  expect(readFileSync(file, 'utf8').startsWith('xxxx')).toBe(true);
  expect(main[2]?.messages[0]?.parts).toEqual([{ type: 'text', text: 'the task' }]);
  expect(main[2]?.messages[1]?.parts.some((p) => p.type === 'tool_call')).toBe(true);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
});

test('cutting that is not enough is followed by a summary over the cut history, and a result under the minimum stays', async () => {
  const { port, summaries } = fake(WINDOW, (n) => (n === 2 ? callAnswer('c2', NEAR_CEILING, WIDE_TEXT) : n < 4 ? callAnswer(`c${n}`, 1000, WIDE_TEXT) : doneAnswer(100)));
  const events = await eventsOf(specOf(port, reader('small')));
  expect(events.filter((e) => e.type === 'compacted').map((e) => (e.type === 'compacted' ? e.how : ''))).toEqual(['summary']);
  expect(summaries).toHaveLength(1);
});

test('two cuts in a row are not made: the second time goes to the summary', async () => {
  const { port, summaries } = fake(WINDOW, (n) => (n === 1 ? callsAnswer(['a1', 'a2'], 100) : n === 2 ? callAnswer('b', NEAR_CEILING, NOTE_TEXT) : n === 3 ? callAnswer('d', NEAR_CEILING, NOTE_TEXT) : doneAnswer(100)));
  const byPath: LoopTool = { ...reader(''), run: ({ path }) => ({ text: path === 'b' || path === 'd' ? MEDIUM : BIG }) };
  const events = await eventsOf(specOf(port, byPath));
  expect(events.filter((e) => e.type === 'compacted').map((e) => (e.type === 'compacted' ? e.how : ''))).toEqual(['pruned', 'summary']);
  expect(summaries).toHaveLength(1);
});

test('a session with a cut history resumes with the cut history', async () => {
  const store = memoryStore();
  const { port } = fake(WINDOW, (n) => (n === 1 ? callsAnswer(['a1', 'a2'], 100) : n === 2 ? callAnswer('b', NEAR_CEILING, NOTE_TEXT) : doneAnswer(100)));
  const byPath: LoopTool = { ...reader(''), run: ({ path }) => ({ text: path === 'b' ? MEDIUM : BIG }) };
  const events = await eventsOf(specOf(port, byPath, store));
  const started = events[0];
  const resumed = contextOf(store.read(started?.type === 'started' ? started.sessionId : '') ?? []);
  const results = resumed.flatMap((msg) => msg.parts.flatMap((p) => (p.type === 'tool_result' ? [p] : [])));
  expect(results.filter((r) => r.text.startsWith(PRUNED_MARK)).map((r) => r.id)).toEqual(['a1', 'a2']);
});

test('the middle is summarised into a message after the task, and the task and the recent turns stay word for word', async () => {
  const store = memoryStore();
  const { port, main, summaries } = fake(WINDOW, (n) => (n === 2 ? callAnswer('c2', NEAR_CEILING, WIDE_TEXT) : n < 4 ? callAnswer(`c${n}`, 1000, WIDE_TEXT) : doneAnswer(100)));
  const events = await eventsOf(specOf(port, reader('small'), store));
  expect(summaries).toHaveLength(1);
  const asked = summaries[0]?.messages[0]?.parts[0];
  expect(asked?.type === 'text' && asked.text).toContain('The task the agent was given:\nthe task');
  const after = main.at(-1)?.messages ?? [];
  const head = after[0]?.parts;
  expect(head).toEqual([{ type: 'text', text: 'the task' }]);
  const account = after[1]?.parts[0];
  expect(after[1]?.role).toBe('user');
  expect(account?.type === 'text' && account.text.startsWith(SUMMARY_PREFIX)).toBe(true);
  expect(after[2]?.role).toBe('assistant');
  expect(events.filter((e) => e.type === 'compacted')).toHaveLength(1);
  const started = events[0];
  expect(contextOf(store.read(started?.type === 'started' ? started.sessionId : '') ?? [])[0]?.parts).toEqual(head);
});

test('a compaction model picked for the run writes the account, and the run model keeps the work', async () => {
  const worker = fake(WINDOW, (n) => (n === 2 ? callAnswer('c2', NEAR_CEILING, WIDE_TEXT) : n < 4 ? callAnswer(`c${n}`, 1000, WIDE_TEXT) : doneAnswer(100)));
  const compactor = fake(WINDOW, () => doneAnswer(1));
  const events = await eventsOf({ ...specOf(worker.port, reader('small')), compactor: { port: compactor.port, model: 'small', output: 1000 } });
  expect(worker.summaries).toHaveLength(0);
  expect(compactor.summaries.map((asked) => asked.model)).toEqual(['small']);
  expect(worker.main.every((asked) => asked.model === 'm')).toBe(true);
  expect(events.filter((e) => e.type === 'compacted')).toHaveLength(1);
});

test('a provider that says the prompt is too long gets a compacted history and the same turn again', async () => {
  const { port, main, summaries } = fake(null, (n) => (n === 1 ? callAnswer('a', 100, LONG_TEXT) : n === 2 ? new Error('prompt is too long: 250000 tokens > 200000 maximum') : doneAnswer(100)));
  const events = await eventsOf(specOf(port, reader(BIG)));
  expect(main).toHaveLength(3);
  expect(events.filter((e) => e.type === 'compacted')).toHaveLength(1);
  expect(summaries).toHaveLength(1);
  const account = main[2]?.messages[1]?.parts[0];
  expect(account?.type === 'text' && account.text.startsWith(SUMMARY_PREFIX)).toBe(true);
  expect(events.at(-2)).toEqual({ type: 'usage', turns: 2 });
  expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
});

test('a model whose server can give it a larger window grows instead of compacting, and one that cannot compacts', async () => {
  const grown = fake(WINDOW, (n) => (n === 1 ? callsAnswer(['a1', 'a2'], 100) : n === 2 ? callAnswer('b', NEAR_CEILING, NOTE_TEXT) : doneAnswer(100)));
  const asked: string[] = [];
  grown.port.grow = async (model) => { asked.push(model); return { window: WINDOW * 2, output: 1000 }; };
  const byPath: LoopTool = { ...reader(''), run: ({ path }) => ({ text: path === 'b' ? MEDIUM : BIG }) };
  const events = await eventsOf(specOf(grown.port, byPath));
  expect(asked).toEqual(['m']);
  expect(events.some((e) => e.type === 'compacted')).toBe(false);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: true });
  const held = fake(WINDOW, (n) => (n === 1 ? callsAnswer(['a1', 'a2'], 100) : n === 2 ? callAnswer('b', NEAR_CEILING, NOTE_TEXT) : doneAnswer(100)));
  held.port.grow = async () => null;
  expect((await eventsOf(specOf(held.port, byPath))).some((e) => e.type === 'compacted')).toBe(true);
});
