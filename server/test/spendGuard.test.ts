import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import '../src/flows/dispatcher.js';
import { runLoop, type LoopTool } from '../src/agents/adapters/duckdock/loop.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import type { Answer, ModelPort } from '../src/agents/adapters/duckdock/transcript.js';
import type { AgentEvent, RunSpec } from '../src/agents/adapters/types.js';
import { afterOf, guardOf, REPEAT_LIMIT, REPEAT_NOTE } from '../src/flows/agentLimits.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { createProject, createTask, getProject, listEvents, newId, RUN_KIND, runRowsOf, startRunRow, updateProject, type Stage } from '../src/db.js';
import { m } from '../src/platform/i18n.js';
import { runSpend } from '../src/agents/runSpend.js';
import { REFERENCE_MODEL, weighedOf } from '../src/agents/prices.js';
import { optionsFor, turnsOf } from '../src/agents/adapters/claude.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-spend-guard-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const stage: Stage = { id: 's1', name: 'Coder', agent_id: '', kind: 'work' };
const TURN = { input: 200, output: 50, cacheRead: 0, cacheWrite: 0 };
const PER_TURN = weighedOf(REFERENCE_MODEL, { tokens_in: TURN.input, tokens_out: TURN.output });
const TURNS = 50;

function runOf(projectName: string): AgentRun {
  const project = createProject({ name: projectName, repo_path: copy, base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Work on it' });
  const runId = newId();
  startRunRow({ id: runId, kind: RUN_KIND.work, projectId: project.id, taskId: task.id, agent: 'Coder', runtime: 'duckdock', model: REFERENCE_MODEL, connectionId: null });
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId, detached: false, timedOut: false }, pulse: null, spend: runSpend(REFERENCE_MODEL), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}
const port = (answer: (n: number) => Answer, seen: { n: number }): ModelPort => ({
  limits: async () => ({ window: null, output: 1000 }),
  async *turn() { seen.n += 1; yield { kind: 'answer', answer: answer(seen.n) }; },
});
const calling = (command: (n: number) => string) => (n: number): Answer => ({ message: { role: 'assistant', parts: [{ type: 'tool_call', id: `c${n}`, name: 'Bash', input: { command: command(n) } }] }, stop: 'tools', refusal: '', usage: TURN });
const bash = (fails: boolean): LoopTool => ({ name: 'Bash', description: 'bash', parallel: false, inputSchema: { type: 'object', properties: {} }, input: z.object({ command: z.string() }), run: () => ({ text: fails ? 'exit 1' : 'ok', isError: fails }) });

async function played(run: AgentRun, answer: (n: number) => Answer, tool: LoopTool) {
  const seen = { n: 0 };
  const events: AgentEvent[] = [];
  for await (const ev of runLoop({ port: port(answer, seen), model: REFERENCE_MODEL, system: 's', tools: [tool], prompt: [{ type: 'text', text: 'go' }], maxTurns: TURNS, signal: new AbortController().signal, guard: guardOf(run), after: afterOf(run), store: memoryStore(), scratch: copy, sessionId: null, fork: false, taskId: null })) {
    if (ev.type === 'pulse') run.spend.pulse(ev.pulse);
    events.push(ev);
  }
  return { events, turns: seen.n };
}

test('a run that crosses the daily limit in the middle stops at its next tool call and parks with the reason', async () => {
  const run = runOf('Day limit');
  updateProject(run.at.project.id, { daily_budget_tokens: PER_TURN * 3 });
  const { events, turns } = await played(run, calling((n) => `step ${n}`), bash(false));
  const reason = m().projectBudgetSpent('Day limit', PER_TURN * 3);
  expect(turns).toBe(3);
  expect(run.parked).toBe(reason);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: false, error: reason });
  expect(runRowsOf(run.task.id)[0]?.weighted).toBe(PER_TURN * 3);
  expect(listEvents(run.task.id).some((e) => e.kind === 'guardrail' && e.text.includes(reason))).toBe(true);
});

test('the weekly limit and the task limit stop a running run the same way', async () => {
  const weekly = runOf('Week limit');
  updateProject(weekly.at.project.id, { weekly_budget_tokens: PER_TURN * 2 });
  expect((await played(weekly, calling((n) => `step ${n}`), bash(false))).turns).toBe(2);
  expect(weekly.parked).toBe(m().projectWeekBudgetSpent('Week limit', PER_TURN * 2));
  const task = runOf('Task limit');
  updateProject(task.at.project.id, { task_budget_tokens: PER_TURN * 2 });
  expect((await played(task, calling((n) => `step ${n}`), bash(false))).turns).toBe(2);
  expect(task.parked).toBe(m().taskBudgetSpent(PER_TURN * 2));
});

test('a command that keeps failing with different arguments gets a note and then ends the run, and each call keeps its time', async () => {
  const run = runOf('Failing');
  const { events, turns } = await played(run, calling((n) => `make attempt-${n}`), bash(true));
  expect(turns).toBe(REPEAT_LIMIT);
  expect(events.at(-1)).toEqual({ type: 'finished', ok: false, error: m().failuresEnded('Bash', REPEAT_LIMIT) });
  const results = events.flatMap((e) => (e.type === 'tool_result' ? [e] : []));
  expect(results[REPEAT_NOTE - 1]?.text).toContain(m().failuresWarn(REPEAT_NOTE, REPEAT_LIMIT));
  expect(results.every((r) => typeof r.ms === 'number')).toBe(true);
  expect(listEvents(run.task.id).some((e) => e.kind === 'guardrail' && e.text === m().failuresNote('Bash', REPEAT_NOTE))).toBe(true);
});

test('a success of the failing tool starts its count again', () => {
  const after = afterOf(runOf('Recovers'));
  for (let i = 1; i < REPEAT_LIMIT; i += 1) after({ tool: 'Bash', input: { command: `try ${i}` }, ok: false, ms: 1, output: 'failed' });
  expect(after({ tool: 'Bash', input: { command: 'fixed' }, ok: true, ms: 1, output: 'ok' })).toEqual({});
  expect(after({ tool: 'Bash', input: { command: 'again' }, ok: false, ms: 1, output: 'failed' })).toEqual({});
});

test('in Claude Code a guard or post-call verdict that ends the run stops the session with its reason', async () => {
  const turns = turnsOf();
  const spec: RunSpec = { cwd: copy, prompt: '', systemPrompt: '', model: '', maxTurns: 5, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: false, reason: 'limit', end: 'limit' }), after: ({ ok }) => (ok ? {} : { end: 'failed again' }) };
  const options = optionsFor(spec, turns);
  const signal = { signal: new AbortController().signal };
  const pre = options.hooks?.PreToolUse?.[0]?.hooks[0];
  const failure = options.hooks?.PostToolUseFailure?.[0]?.hooks[0];
  const base = { session_id: 's', transcript_path: '', cwd: copy };
  const denied = await pre?.({ ...base, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: {}, tool_use_id: 't1' }, 't1', signal);
  expect(denied).toMatchObject({ continue: false, stopReason: 'limit', hookSpecificOutput: { permissionDecision: 'deny' } });
  expect(turns.ended).toBe('limit');
  const failed = await failure?.({ ...base, hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_input: {}, tool_use_id: 't2', error: 'exit 1', duration_ms: 42 }, 't2', signal);
  expect(failed).toMatchObject({ continue: false });
  expect(turns.took.get('t2')).toBe(42);
});
