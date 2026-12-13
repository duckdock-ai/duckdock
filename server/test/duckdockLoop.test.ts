import { expect, test } from 'bun:test';
import { z } from 'zod';
import { CONTINUE_AFTER_CUT, MAX_LENGTH_CUTS, runLoop, STOPPED_TOOL, type LoopSpec, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { contextOf, memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import { ModelLimited, type Answer, type Message, type ModelPort, type Part, type TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';
import { m } from '../src/platform/i18n.js';

const TOKENS = { input: 100, output: 20, cacheRead: 40, cacheWrite: 0 };
const TURNS = 10;
const RESET_AT = 123;
const PARALLEL_WAIT_MS = 50;

type Script = (messages: Message[]) => Answer;
const says = (text: string): Answer => ({ message: { role: 'assistant', parts: [{ type: 'text', text }] }, stop: 'done', refusal: '', usage: TOKENS });
const calls = (...list: [string, Record<string, unknown>][]): Answer => ({
  message: { role: 'assistant', parts: list.map(([name, input], i): Part => ({ type: 'tool_call', id: `c${i}`, name, input })) }, stop: 'tools', refusal: '', usage: TOKENS,
});

function fakePort(scripts: Script[], seen: TurnRequest[] = []): ModelPort {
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

const tool = (name: string, run: LoopTool['run'], parallel = true): LoopTool => ({
  name, description: name, parallel, run,
  inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
  input: z.object({ path: z.string() }),
});

function specOf(port: ModelPort, over: Partial<LoopSpec> = {}): LoopSpec {
  return { port, model: 'm', system: 'sys', tools: [], prompt: [{ type: 'text', text: 'go' }], maxTurns: TURNS, signal: new AbortController().signal, guard: () => ({ allow: true }), store: memoryStore(), sessionId: null, fork: false, taskId: 't', ...over };
}
async function eventsOf(spec: LoopSpec): Promise<AgentEvent[]> {
  const all: AgentEvent[] = [];
  for await (const ev of runLoop(spec)) all.push(ev);
  return all;
}
const lastResults = (request: TurnRequest | undefined) => request?.messages.at(-1)?.parts.flatMap((p) => (p.type === 'tool_result' ? [p] : [])) ?? [];
const finished = (events: AgentEvent[]) => events.at(-1);

test('the loop calls a tool, gives the result back to the model and finishes with the turns and tokens counted', async () => {
  const seen: TurnRequest[] = [];
  const port = fakePort([() => calls(['Read', { path: 'a.ts' }]), () => says('done')], seen);
  const events = await eventsOf(specOf(port, { tools: [tool('Read', ({ path }) => ({ text: `body of ${String(path)}` }))] }));
  expect(events[0]).toMatchObject({ type: 'started' });
  expect(events.filter((e) => e.type === 'tool_call')).toEqual([{ type: 'tool_call', name: 'Read', summary: 'a.ts', id: 'c0', input: { path: 'a.ts' } }]);
  expect(events.find((e) => e.type === 'tool_result')).toMatchObject({ ok: true, text: 'body of a.ts', id: 'c0' });
  expect(events.find((e) => e.type === 'message')).toEqual({ type: 'message', text: 'done' });
  expect(events.at(-2)).toEqual({ type: 'usage', turns: 2 });
  expect(finished(events)).toEqual({ type: 'finished', ok: true });
  expect(lastResults(seen[1])).toEqual([{ type: 'tool_result', id: 'c0', text: 'body of a.ts', isError: false, pictures: [] }]);
  const pulses = events.flatMap((e) => (e.type === 'pulse' ? [e.pulse] : []));
  expect(pulses.at(-1)).toMatchObject({ tokens: TOKENS.output * 2, input: TOKENS.input * 2, cacheRead: TOKENS.cacheRead * 2 });
});

function concurrency() {
  let running = 0;
  let most = 0;
  const run: LoopTool['run'] = async () => {
    running += 1;
    most = Math.max(most, running);
    await new Promise((resolve) => setTimeout(resolve, PARALLEL_WAIT_MS));
    running -= 1;
    return { text: 'ok' };
  };
  return { run, most: () => most };
}

test('several reading calls of one answer run at the same time; a batch with a writing tool runs in order', async () => {
  const together = concurrency();
  const port = fakePort([() => calls(['Read', { path: 'a' }], ['Grep', { path: 'b' }]), () => says('ok')]);
  await eventsOf(specOf(port, { tools: [tool('Read', together.run), tool('Grep', together.run)] }));
  expect(together.most()).toBe(2);
  const inOrder = concurrency();
  const seen: TurnRequest[] = [];
  const writing = fakePort([() => calls(['Read', { path: 'a' }], ['Write', { path: 'b' }]), () => says('ok')], seen);
  await eventsOf(specOf(writing, { tools: [tool('Read', inOrder.run), tool('Write', inOrder.run, false)] }));
  expect(inOrder.most()).toBe(1);
  expect(lastResults(seen[1]).map((r) => r.id)).toEqual(['c0', 'c1']);
});

test('a failing tool, an unknown tool and bad arguments come back to the model as error results, and the run goes on', async () => {
  const seen: TurnRequest[] = [];
  const port = fakePort([() => calls(['Read', { path: 'a' }], ['Nope', {}], ['Read', { file: 1 }]), () => says('recovered')], seen);
  const events = await eventsOf(specOf(port, { tools: [tool('Read', () => { throw new Error('disk on fire'); }, false)] }));
  const results = lastResults(seen[1]);
  expect(results.map((r) => r.isError)).toEqual([true, true, true]);
  expect(results[0]?.text).toBe('disk on fire');
  expect(results[1]?.text).toContain('No tool named "Nope"');
  expect(results[2]?.text).toContain('Invalid arguments for tool "Read"');
  expect(results[2]?.text).toContain('{"file":1}');
  expect(events.filter((e) => e.type === 'tool_result').map((e) => e.type === 'tool_result' && e.ok)).toEqual([false, false, false]);
  expect(finished(events)).toEqual({ type: 'finished', ok: true });
});

test('the turn limit stops the run as out of turns, after one notice near the end, and keeps the session', async () => {
  const store = memoryStore();
  const seen: TurnRequest[] = [];
  const max = 2;
  const events = await eventsOf(specOf(fakePort([() => calls(['Read', { path: 'a' }])], seen), { maxTurns: max, store, tools: [tool('Read', () => ({ text: 'x' }))] }));
  expect(events.at(-2)).toEqual({ type: 'usage', turns: max });
  expect(finished(events)).toMatchObject({ type: 'finished', ok: false, outOfTurns: true });
  expect(seen[1]?.messages.at(-1)?.parts.at(-1)).toEqual({ type: 'text', text: m().turnsNotice(1, max) });
  const started = events[0];
  const id = started?.type === 'started' ? started.sessionId : '';
  expect(contextOf(store.read(id) ?? []).at(-1)?.role).toBe('user');
});

test('a call the guard refuses is not run and the model gets the reason', async () => {
  let ran = false;
  const seen: TurnRequest[] = [];
  const guarded: string[] = [];
  const port = fakePort([() => calls(['Bash', { path: 'rm -rf /' }]), () => says('ok')], seen);
  await eventsOf(specOf(port, { tools: [tool('Bash', () => { ran = true; return { text: '' }; }, false)], guard: (name, input, counted) => { guarded.push(`${name} ${JSON.stringify(input)} ${counted}`); return { allow: false, reason: 'not here' }; } }));
  expect(ran).toBe(false);
  expect(guarded).toEqual(['Bash {"path":"rm -rf /"} true']);
  expect(lastResults(seen[1])).toEqual([{ type: 'tool_result', id: 'c0', text: 'not here', isError: true, pictures: [] }]);
});

test('cancelling stops the run, and every call the model made still has a result for the next start', async () => {
  const abort = new AbortController();
  const store = memoryStore();
  const port = fakePort([() => calls(['Read', { path: 'a' }], ['Read', { path: 'b' }]), () => says('never')]);
  const events = await eventsOf(specOf(port, { signal: abort.signal, store, tools: [tool('Read', () => { abort.abort(); return { text: 'first' }; }, false)] }));
  expect(finished(events)).toEqual({ type: 'finished', ok: false, error: m().runStopped });
  const started = events[0];
  const context = contextOf(store.read(started?.type === 'started' ? started.sessionId : '') ?? []);
  expect(context.at(-1)?.parts).toEqual([
    { type: 'tool_result', id: 'c0', text: 'first', isError: false, pictures: [] },
    { type: 'tool_result', id: 'c1', text: STOPPED_TOOL, isError: true, pictures: [] },
  ]);
});

test('a session resumes with its history and first system prompt, forks without changing the original, and an unknown one is refused', async () => {
  const store = memoryStore();
  const first = await eventsOf(specOf(fakePort([() => says('one')]), { store }));
  const id = first[0]?.type === 'started' ? first[0].sessionId : '';
  const seen: TurnRequest[] = [];
  const again = await eventsOf(specOf(fakePort([() => says('two')], seen), { store, sessionId: id, system: 'changed', prompt: [{ type: 'text', text: 'more' }] }));
  expect(again[0]).toEqual({ type: 'started', sessionId: id });
  expect(seen[0]?.system).toBe('sys');
  expect(seen[0]?.messages.map((msg) => msg.role)).toEqual(['user', 'assistant', 'user']);
  const forked = await eventsOf(specOf(fakePort([() => says('three')]), { store, sessionId: id, fork: true }));
  const forkId = forked[0]?.type === 'started' ? forked[0].sessionId : '';
  expect(forkId).not.toBe(id);
  expect(contextOf(store.read(id) ?? [])).toHaveLength(4);
  expect(contextOf(store.read(forkId) ?? [])).toHaveLength(6);
  expect(await eventsOf(specOf(fakePort([]), { store, sessionId: 'gone' }))).toEqual([{ type: 'finished', ok: false, error: m().sessionLost }]);
});

test('a cut answer is asked to continue a few times, a refusal and a rate limit end the run with their reason', async () => {
  const cut: Answer = { ...says('half'), stop: 'length' };
  const seen: TurnRequest[] = [];
  const cutEvents = await eventsOf(specOf(fakePort([() => cut], seen)));
  expect(finished(cutEvents)).toEqual({ type: 'finished', ok: false, error: m().answerCut });
  expect(seen).toHaveLength(MAX_LENGTH_CUTS + 1);
  expect(seen[1]?.messages.at(-1)?.parts).toEqual([{ type: 'text', text: CONTINUE_AFTER_CUT }]);
  const refused = await eventsOf(specOf(fakePort([() => ({ ...says(''), stop: 'refusal', refusal: 'policy' })])));
  expect(finished(refused)).toEqual({ type: 'finished', ok: false, error: m().modelRefused('policy') });
  const limitedPort: ModelPort = { limits: async () => ({ window: null, output: 1 }), turn: async function* () { yield* []; throw new ModelLimited('429 rate limit', RESET_AT); } };
  const limited = await eventsOf(specOf(limitedPort));
  expect(limited.slice(-3)).toEqual([{ type: 'limited', until: RESET_AT }, { type: 'usage', turns: 1 }, { type: 'finished', ok: false, error: '429 rate limit' }]);
});
