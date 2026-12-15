import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { handleAgentEvent, type AgentEvent } from '../src/agents/adapters/types.js';
import { onAgentEvent } from '../src/flows/agentEvents.js';
import type { AgentRun, Started } from '../src/flows/agentRun.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { countRunDetail, createAgent, listEvents, createProject, createTask, endRunRow, getProject, newId, promptText, RUN_KIND, setRunPrompt, startRunRow, type Stage } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { spendOfProject, spendOfTask } from '../src/projects/budget.js';
import { runSpend } from '../src/agents/runSpend.js';
import { pricedOf } from '../src/agents/prices.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-run-records-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Records', repo_path: copy, base_branch: 'main', slots: 1 });
const agent = createAgent({ name: 'Recorder', prompt: 'Work.' });
const stage: Stage = { id: 's1', name: 'Recorder', agent_id: agent.id, kind: 'work' };
const SUBAGENT = { tokens_in: 4_000, tokens_out: 100, cache_read: 0, cache_write: 0, cache_write_hour: 0 };

test('a run record says which model ran, its tokens by kind, how long each tool took, which calls failed and what each sub-agent cost', () => {
  const task = createTask({ project_id: project.id, title: 'Keep a record' });
  const runId = newId();
  startRunRow({ id: runId, kind: RUN_KIND.work, projectId: project.id, taskId: task.id, agent: agent.name, runtime: 'claude-code', model: 'claude-opus-5-5', connectionId: null });
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId, token: '' };
  const agentRun: AgentRun = { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId, detached: false, timedOut: false }, pulse: null, spend: runSpend('claude-opus-5-5'), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
  const started: Started = { agent, sessionKey: agent.id, session: null, stream: (async function* () {})(), port: 0, connectionId: '', again: {} as never };
  const events: AgentEvent[] = [
    { type: 'started', sessionId: 'sess', model: 'claude-sonnet-5-5' },
    { type: 'tool_call', name: 'Bash', summary: 'bun test', id: 'a', input: { command: 'bun test' } },
    { type: 'tool_result', ok: false, text: 'exit 1', id: 'a', output: '1 failing', ms: 900 },
    { type: 'tool_call', name: 'Bash', summary: 'bun test', id: 'b', input: { command: 'bun test' } },
    { type: 'tool_result', ok: true, text: 'ok', id: 'b', output: 'all pass', ms: 700 },
    { type: 'subagent', spend: { id: 'x', agent: 'Explore', model: 'claude-haiku-5-5', spent: SUBAGENT, tools: 4, ms: 3_000, done: true } },
  ];
  for (const ev of events) handleAgentEvent(onAgentEvent, ev, { run: agentRun, started });
  countRunDetail(runId, 'thinking_dropped');
  countRunDetail(runId, 'thinking_dropped', 2);
  endRunRow(runId, 'ok', agentRun.spend.total(), agentRun.spend.model());
  const record = run(spendOfTask, { task_id: task.id }, operator).runs[0];
  expect(record).toMatchObject({ model: 'claude-sonnet-5-5', agent: agent.name, status: 'ok', details: { thinking_dropped: 3 } });
  expect(record?.tokens.weighted).toBe(pricedOf('claude-haiku-5-5', SUBAGENT).weighted);
  expect(record?.tools).toEqual([{ tool: 'Bash', calls: 2, failed: 1, ms_total: 1_600, ms_max: 900 }]);
  expect(record?.failed_calls).toEqual([{ tool: 'Bash', call: 'Bash bun test', ms: 900, output: '1 failing' }]);
  expect(record?.subagents).toEqual([{ subagent: 'Explore', model: 'claude-haiku-5-5', tools: 4, ms: 3_000, ...pricedOf('claude-haiku-5-5', SUBAGENT) }]);
  const spend = run(spendOfProject, { project_id: project.id }, operator);
  expect(spend.models.today.map((one) => one.model)).toEqual(['claude-sonnet-5-5']);
  expect(spend.weekly_budget_tokens).toBe(0);
});

test('a tool line names a file inside the worktree by its path in the worktree when the agent sees the worktree by its real path', () => {
  const real = join(realpathSync(copy), 'real-worktree');
  mkdirSync(join(real, 'docs'), { recursive: true });
  const linked = join(copy, 'linked-worktree');
  symlinkSync(real, linked);
  const task = createTask({ project_id: project.id, title: 'Read a file' });
  const runId = newId();
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId, token: '' };
  const agentRun: AgentRun = { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId, detached: false, timedOut: false }, pulse: null, spend: runSpend('m'), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: linked, closeBridge: () => undefined, calls: new Map(), called: 0 };
  const started: Started = { agent, sessionKey: agent.id, session: null, stream: (async function* () {})(), port: 0, connectionId: '', again: {} as never };
  const file = join(real, 'docs', 'ghost.md');
  handleAgentEvent(onAgentEvent, { type: 'tool_call', name: 'Read', summary: file, id: 'r', input: { file_path: file } }, { run: agentRun, started });
  const line = listEvents(task.id).find((one) => one.kind === 'tool');
  expect(line?.text).toBe('Read docs/ghost.md');
  expect(JSON.parse(line?.detail ?? '{}').input).toEqual({ file_path: 'docs/ghost.md' });
});

test('a call refused because the run reached its spend limit leaves no error line, since the run already says why it stopped', () => {
  const task = createTask({ project_id: project.id, title: 'Spend it all' });
  const runId = newId();
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId, token: '' };
  const limit = 'The task has used its budget of 1000 tokens.';
  const agentRun: AgentRun = { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId, detached: false, timedOut: false }, pulse: null, spend: runSpend('m'), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0, parked: limit };
  const started: Started = { agent, sessionKey: agent.id, session: null, stream: (async function* () {})(), port: 0, connectionId: '', again: {} as never };
  const events: AgentEvent[] = [
    { type: 'tool_call', name: 'Bash', summary: 'ls', id: 'a', input: { command: 'ls' } },
    { type: 'tool_result', ok: false, text: `PreToolUse:Bash hook error: ${limit}`, id: 'a' },
    { type: 'tool_call', name: 'Bash', summary: 'false', id: 'b', input: { command: 'false' } },
    { type: 'tool_result', ok: false, text: 'exit 1', id: 'b' },
  ];
  for (const ev of events) handleAgentEvent(onAgentEvent, ev, { run: agentRun, started });
  expect(listEvents(task.id).filter((one) => one.kind === 'tool_error').map((one) => one.text)).toEqual(['exit 1']);
});

test('each run keeps the hash of what the agent was given, the text is stored once, and a changed prompt shows on the run', () => {
  const task = createTask({ project_id: project.id, title: 'Watch the prompt' });
  const runs = ['first', 'same', 'changed'].map(() => newId());
  for (const id of runs) startRunRow({ id, kind: RUN_KIND.work, projectId: project.id, taskId: task.id, agent: agent.name, runtime: 'duckdock', model: 'm', connectionId: null });
  const [first = '', same = '', changed = ''] = runs;
  const hash = setRunPrompt(first, 'rules v1');
  expect(setRunPrompt(same, 'rules v1')).toBe(hash);
  const other = setRunPrompt(changed, 'rules v2');
  expect(other).not.toBe(hash);
  expect(promptText(hash)).toBe('rules v1');
  const records = run(spendOfTask, { task_id: task.id }, operator).runs;
  expect(records.map((one) => [one.prompt_hash, one.prompt_changed])).toEqual([[hash, false], [hash, false], [other, true]]);
});
