import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import '../src/flows/dispatcher.js';
import { runLoop, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { unparsedAnswer, unparsedInput } from '../src/agents/adapters/duckdock/toolCallRepair.js';
import { LOOP_CHECK_CHARS } from '../src/agents/adapters/duckdock/repetition.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { Answer, ModelPort, TurnRequest } from '../src/agents/adapters/duckdock/transcript.js';
import type { AgentEvent } from '../src/agents/adapters/types.js';
import { REPEAT_LIMIT, REPEAT_NOTE, afterOf, guardOf } from '../src/flows/agentLimits.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { createProject, createTask, getProject, type Stage } from '../src/db.js';
import { m } from '../src/platform/i18n.js';
import { runSpend } from '../src/agents/runSpend.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-repeats-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const project = createProject({ name: 'Repeats', repo_path: copy, base_branch: 'main', slots: 1 });
const stage: Stage = { id: 's1', name: 'Coder', agent_id: '', kind: 'work' };
const TOKENS = { input: 10, output: 5, cacheRead: 0, cacheWrite: 0 };
const TURNS = 50;
const LOOK = { command: 'ls' };

function runOf(): AgentRun {
  const task = createTask({ project_id: project.id, title: 'Look around' });
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}
function port(answer: () => Answer, seen: TurnRequest[]): ModelPort {
  return {
    limits: async () => ({ window: null, output: 1000 }),
    async *turn(request) {
      seen.push({ ...request, messages: structuredClone(request.messages) });
      yield { kind: 'answer', answer: answer() };
    },
  };
}
const looking = (): Answer => ({ message: { role: 'assistant', parts: [{ type: 'tool_call', id: 'c', name: 'Bash', input: LOOK }] }, stop: 'tools', refusal: '', usage: TOKENS });
function limitsOf() {
  const run = runOf();
  return { guard: guardOf(run), after: afterOf(run) };
}
async function eventsOf(answer: () => Answer, tools: LoopTool[], limits: { guard: ReturnType<typeof guardOf>; after?: ReturnType<typeof afterOf> } = limitsOf()): Promise<{ events: AgentEvent[]; seen: TurnRequest[] }> {
  const seen: TurnRequest[] = [];
  const events: AgentEvent[] = [];
  for await (const ev of runLoop({ port: port(answer, seen), model: 'm', system: 's', tools, prompt: [{ type: 'text', text: 'go' }], maxTurns: TURNS, signal: new AbortController().signal, guard: limits.guard, after: limits.after, store: memoryStore(), scratch: copy, sessionId: null, fork: false, taskId: null })) events.push(ev);
  return { events, seen };
}
const resultText = (request: TurnRequest | undefined) => request?.messages.at(-1)?.parts.flatMap((p) => (p.type === 'tool_result' ? [p.text] : [])).join('') ?? '';

test('the same call made again and again gets a note on the third time and ends the run with its reason at the limit', async () => {
  let ran = 0;
  const bash: LoopTool = { name: 'Bash', description: 'bash', parallel: false, inputSchema: { type: 'object', properties: {} }, input: z.object({ command: z.string() }), run: () => { ran += 1; return { text: 'a.txt' }; } };
  const { events, seen } = await eventsOf(looking, [bash]);
  expect(resultText(seen[REPEAT_NOTE - 1])).toBe('a.txt');
  expect(resultText(seen[REPEAT_NOTE])).toBe(`a.txt\n\n${m().repeatWarn(REPEAT_NOTE, REPEAT_LIMIT)}`);
  expect(resultText(seen[REPEAT_NOTE + 1])).toBe('a.txt');
  expect(ran).toBe(REPEAT_LIMIT);
  expect(seen).toHaveLength(REPEAT_LIMIT);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: false, error: m().repeatEnded('Bash', REPEAT_LIMIT) });
});

test('an answer that keeps repeating the same text ends the run instead of being sent back to the model', async () => {
  const line = 'I will check the file again.\n';
  const looped = (): Answer => ({ message: { role: 'assistant', parts: [{ type: 'text', text: line.repeat(Math.ceil(LOOP_CHECK_CHARS / line.length)) }, { type: 'tool_call', id: 'c', name: 'Bash', input: LOOK }] }, stop: 'tools', refusal: '', usage: TOKENS });
  const { events, seen } = await eventsOf(looped, [], { guard: () => ({ allow: true }) });
  expect(seen).toHaveLength(1);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: false, error: m().answerLoops });
});

test('the same malformed call is counted too: a note on the third time and the end of the run at the limit', async () => {
  const bash: LoopTool = { name: 'Bash', description: 'bash', parallel: false, inputSchema: { type: 'object', properties: {} }, input: z.object({ command: z.string() }), run: () => ({ text: 'never' }) };
  const broken = (): Answer => ({ message: { role: 'assistant', parts: [{ type: 'tool_call', id: 'c', name: 'Bash', input: unparsedInput('{"command": "ls') }] }, stop: 'tools', refusal: '', usage: TOKENS });
  const { events, seen } = await eventsOf(broken, [bash]);
  expect(resultText(seen[REPEAT_NOTE])).toBe(`${unparsedAnswer('Bash', '{"command": "ls')}\n\n${m().repeatWarn(REPEAT_NOTE, REPEAT_LIMIT)}`);
  expect(seen).toHaveLength(REPEAT_LIMIT);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: false, error: m().repeatEnded('Bash', REPEAT_LIMIT) });
  const unknown = (): Answer => ({ message: { role: 'assistant', parts: [{ type: 'tool_call', id: 'c', name: 'Bsh', input: { command: 'ls' } }] }, stop: 'tools', refusal: '', usage: TOKENS });
  expect((await eventsOf(unknown, [bash])).events.at(-1)).toEqual({ type: 'finished', ok: false, error: m().repeatEnded('Bsh', REPEAT_LIMIT) });
});

test('the same poll answered with new output each time is waiting, not repeating, and the run goes on', async () => {
  const POLLS = REPEAT_LIMIT + 5;
  let polled = 0;
  const poll: LoopTool = { name: 'mcp__duckdock__process_poll', description: 'poll', parallel: false, inputSchema: { type: 'object', properties: {} }, input: z.object({ id: z.string(), wait_ms: z.number() }), run: () => { polled += 1; return { text: `checked ${polled} files` }; } };
  const polling = (): Answer => (polled < POLLS
    ? { message: { role: 'assistant', parts: [{ type: 'tool_call', id: 'c', name: poll.name, input: { id: 'p1', wait_ms: 30_000 } }] }, stop: 'tools', refusal: '', usage: TOKENS }
    : { message: { role: 'assistant', parts: [{ type: 'text', text: 'The check passed.' }] }, stop: 'done', refusal: '', usage: TOKENS });
  const { events, seen } = await eventsOf(polling, [poll]);
  expect(polled).toBe(POLLS);
  expect(seen.map(resultText).some((text) => text.includes(m().repeatWarn(REPEAT_NOTE, REPEAT_LIMIT)))).toBe(false);
  expect(events.at(-1)).toMatchObject({ type: 'finished', ok: true });
});
