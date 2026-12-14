import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { handleAgentEvent, type AgentEvent } from '../src/agents/adapters/types.js';
import { onAgentEvent } from '../src/flows/agentEvents.js';
import type { AgentRun, Started } from '../src/flows/agentRun.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { runSpend } from '../src/agents/runSpend.js';
import { createProject, createTask, getProject, getTask, listEvents, type Agent, type Stage } from '../src/db.js';
import { PLAN_EVENT, planOf } from '../src/agents/plan.shared.js';
import { ONE_AT_A_TIME, planTool } from '../src/agents/adapters/duckdock/planTool.js';
import { compact } from '../src/agents/adapters/duckdock/compaction.js';
import type { Message, ModelPort } from '../src/agents/adapters/duckdock/transcript.js';
import { m } from '../src/platform/i18n.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-plan-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const project = createProject({ name: 'Plans', repo_path: copy, base_branch: 'main', slots: 1 });
const stage: Stage = { id: 's1', name: 'Coder', agent_id: '', kind: 'work' };
const todos = (...states: string[]) => ({ todos: states.map((status, i) => ({ content: `Item ${i + 1}`, status, activeForm: `Doing item ${i + 1}` })) });

function liveOf() {
  const task = createTask({ project_id: project.id, title: 'Plan the work' });
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  const run: AgentRun = { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
  const started = { agent: { name: 'Coder' } as Agent } as Started;
  return { run, started, send: (ev: AgentEvent) => handleAgentEvent(onAgentEvent, ev, { run, started }) };
}

test('a task agent that keeps a plan shows one plan in the task feed, updated in place, and no tool lines for it', () => {
  const { run, send } = liveOf();
  send({ type: 'tool_call', name: 'TodoWrite', summary: '', id: 'a', input: todos('in_progress', 'pending') });
  send({ type: 'tool_result', ok: true, text: '', id: 'a' });
  send({ type: 'tool_call', name: 'TodoWrite', summary: '', id: 'b', input: todos('completed', 'in_progress') });
  send({ type: 'tool_result', ok: true, text: '', id: 'b' });
  const events = listEvents(run.task.id);
  expect(events.filter((e) => e.kind === 'tool')).toEqual([]);
  const plans = events.filter((e) => e.kind === PLAN_EVENT);
  expect(plans).toHaveLength(1);
  expect(planOf(plans[0]?.detail ?? '').map((item) => item.state)).toEqual(['completed', 'in_progress']);
  expect(plans[0]?.text).toBe('Doing item 2');
  expect(getTask(run.task.id)?.activity).toContain('Doing item 2');
});

test('Claude Code task lists feed the same plan', () => {
  const { run, send } = liveOf();
  send({ type: 'tool_call', name: 'TaskCreate', summary: '', id: 'c', input: { subject: 'Write the test', activeForm: 'Writing the test' } });
  send({ type: 'tool_result', ok: true, text: '', id: 'c', data: { task: { id: '7', subject: 'Write the test' } } });
  send({ type: 'tool_call', name: 'TaskUpdate', summary: '', id: 'd', input: { taskId: '7', status: 'completed' } });
  send({ type: 'tool_result', ok: true, text: '', id: 'd' });
  const plan = listEvents(run.task.id).find((e) => e.kind === PLAN_EVENT);
  expect(planOf(plan?.detail ?? '')).toEqual([{ id: '7', text: 'Write the test', active: 'Writing the test', state: 'completed' }]);
  expect(plan?.text).toBe(m().planLine(1, 1));
});

test('the plan tool of the own runtime keeps one item at a time in progress', async () => {
  const tool = planTool();
  const signal = new AbortController().signal;
  expect(await tool.run(todos('completed', 'in_progress', 'pending'), signal)).toEqual({ text: 'Plan kept: 1 of 3 done. Now: Item 2' });
  expect(await tool.run(todos('in_progress', 'in_progress'), signal)).toEqual({ text: ONE_AT_A_TIME, isError: true });
});

test('the plan survives a compaction of the own runtime', async () => {
  const call = (id: string, input: unknown): Message => ({ role: 'assistant', parts: [{ type: 'tool_call', id, name: 'TodoWrite', input: input as Record<string, unknown> }] });
  const result = (id: string): Message => ({ role: 'user', parts: [{ type: 'tool_result', id, text: 'x'.repeat(4000), isError: false, pictures: [] }] });
  const context: Message[] = [{ role: 'user', parts: [{ type: 'text', text: 'task' }] }, call('a', todos('completed', 'in_progress')), result('a'), ...Array.from({ length: 6 }, (_, i) => [call(`r${i}`, {}), result(`r${i}`)]).flat()];
  const port: ModelPort = { limits: async () => ({ window: null, output: 100 }), async *turn() { yield { kind: 'answer', answer: { message: { role: 'assistant', parts: [{ type: 'text', text: 'summary' }] }, stop: 'done', refusal: '', usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 } } }; } };
  const tool = planTool();
  const work = compact({ port, model: 'm', signal: new AbortController().signal, output: 100, context, inputTokens: 1_000_000, window: 40_000, kept: (tail) => (tool.kept && !tool.kept(tail) ? tool.kept(context) : '') });
  let step = await work.next();
  while (!step.done) step = await work.next();
  const textOf = (message: Message | undefined) => message?.parts.map((part) => (part.type === 'text' ? part.text : '')).join('\n') ?? '';
  const account = textOf(step.value?.context.find((message) => textOf(message).includes('summary')));
  expect(textOf(step.value?.context[0])).toBe('task');
  expect(account).toContain('summary');
  expect(account).toContain('[x] Item 1');
  expect(account).toContain('[>] Item 2');
});
