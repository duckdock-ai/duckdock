import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf, hostsFor } from '../src/flows/agentLimits.js';
import { conclude } from '../src/flows/agentEnd.js';
import { NETWORK_ASK } from '../src/agents/adapters/types.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { run } from '../src/platform/command.js';
import { askAnswer } from '../src/flows/permissionCommands.js';
import { taskMessage, taskUpdate } from '../src/tasks/taskCommands.js';
import { createProject, createTask, getAsk, getProject, getTask, listEvents, livePermissionRules, noteReport, openAsksOfTask, setTask, type Stage, type Task } from '../src/db.js';
import { m } from '../src/platform/i18n.js';
import { RESULT } from '../src/shapes/stepResult.shared.js';
import { runSpend } from '../src/agents/runSpend.js';
import { STATUS_EVENT, readMove } from '../src/shapes/taskMoves.shared.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-network-ask-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Research', repo_path: copy, base_branch: 'main', slots: 1 });
const stage: Stage = { id: 's1', name: 'Research', agent_id: '', kind: 'work' };

function runOf(task: Task): AgentRun {
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly: true } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}

async function heldAsking(task: Task, hosts: string[]): Promise<Record<string, string>> {
  const asking = runOf(task);
  for (const host of hosts) await guardOf(asking)(NETWORK_ASK, { host }, false);
  noteReport(task.id, { held: { ts: Date.now(), text: 'asks', question: true, asks: asking.outcome.asks } });
  setTask(task.id, { status: 'review' });
  return Object.fromEntries(openAsksOfTask(task.id).map((ask) => [ask.subject, ask.id]));
}

test('a refused host becomes a request to the person, and the agent is told to stop instead of working around it', async () => {
  const task = createTask({ project_id: project.id, title: 'Read the reference' });
  const agentRun = runOf(task);
  const guard = guardOf(agentRun);
  const refused = await guard(NETWORK_ASK, { host: 'github.com' }, false);
  expect(refused.allow).toBe(false);
  expect(refused.reason).toContain('End your turn now');
  expect(openAsksOfTask(task.id).map((ask) => [ask.kind, ask.subject])).toEqual([['host', 'github.com']]);
  expect(agentRun.outcome.asks).toEqual(openAsksOfTask(task.id).map((ask) => ask.id));
  const after = await guard('Bash', { command: 'find ~ -name reference' }, true);
  expect(after.allow).toBe(false);
  expect(after.reason).toContain('github.com');
  const held = await conclude(task, agentRun);
  expect(held).toEqual(expect.objectContaining({ kind: RESULT.holds, question: true, asks: agentRun.outcome.asks }));
});

test('allowing for the task opens the host for the next run of that task only and resumes it', async () => {
  const task = createTask({ project_id: project.id, title: 'Clone it' });
  const asked = await heldAsking(task, ['github.com']);
  await run(askAnswer, { id: asked['github.com'], choice: 'task' }, operator);
  const now = getTask(task.id) ?? task;
  expect(now.status).not.toBe('review');
  expect(listEvents(task.id).some((one) => one.text.includes('allowed: github.com (for this task)'))).toBe(true);
  expect(hostsFor(runOf(now))).toContain('github.com');
  expect(await guardOf(runOf(now))(NETWORK_ASK, { host: 'github.com' }, false)).toEqual({ allow: true });
  expect(hostsFor(runOf(createTask({ project_id: project.id, title: 'Another' })))).not.toContain('github.com');
});

test('allowing for the project makes a project rule, refusing keeps it closed without asking again', async () => {
  const task = createTask({ project_id: project.id, title: 'Two hosts' });
  const asked = await heldAsking(task, ['registry.npmjs.org', 'example.com']);
  await run(askAnswer, { id: asked['registry.npmjs.org'], choice: 'project' }, operator);
  expect(getTask(task.id)?.status).toBe('review');
  expect(livePermissionRules().some((rule) => rule.kind === 'host' && rule.scope === 'project' && rule.scope_id === project.id && rule.pattern === 'registry.npmjs.org' && rule.origin === 'answer')).toBe(true);
  expect(hostsFor(runOf(createTask({ project_id: project.id, title: 'Next' })))).toContain('registry.npmjs.org');
  await run(askAnswer, { id: asked['example.com'], choice: 'refuse' }, operator);
  const now = getTask(task.id) ?? task;
  expect(now.status).not.toBe('review');
  const again = runOf(now);
  expect((await guardOf(again)(NETWORK_ASK, { host: 'example.com' }, false)).reason).toContain('refused');
  expect(again.outcome.asks).toEqual([]);
  expect(() => run(askAnswer, { id: asked['example.com'] ?? '', choice: 'task' }, operator)).toThrow();
});

test('a person who answers the request of a task is recorded as the one who sent it back to work', async () => {
  const task = createTask({ project_id: project.id, title: 'Answered by a person' });
  const ids = await heldAsking(task, ['example.org']);
  run(askAnswer, { id: ids['example.org'], choice: 'refuse', note: '' }, operator);
  expect(getTask(task.id)?.status).toBe('ready');
  const moved = readMove(listEvents(task.id).findLast((e) => e.kind === STATUS_EVENT)?.detail);
  expect(moved).toMatchObject({ to: 'ready', person: true });
});

test('a request the task moved on from closes as unanswered and says so in the task history', async () => {
  const task = createTask({ project_id: project.id, title: 'Moved on by the person' });
  const ids = await heldAsking(task, ['example.org']);
  await run(taskUpdate, { id: task.id, status: 'backlog' }, operator);
  expect(openAsksOfTask(task.id)).toEqual([]);
  expect(getAsk(ids['example.org'] ?? '')?.status).toBe('withdrawn');
  expect(listEvents(task.id).map((one) => one.text)).toContain(m().ask.closedUnanswered('example.org'));
  expect(() => run(askAnswer, { id: ids['example.org'] ?? '', choice: 'task' }, operator)).toThrow();
});

test('a person who sends a waiting task back to work closes its open requests, and the next run asks anew', async () => {
  const task = createTask({ project_id: project.id, title: 'Told to go on' });
  const ids = await heldAsking(task, ['example.net']);
  await run(taskMessage, { id: task.id, text: 'Do it without the network' }, operator);
  expect(getAsk(ids['example.net'] ?? '')?.status).toBe('withdrawn');
  const again = runOf(getTask(task.id) ?? task);
  await guardOf(again)(NETWORK_ASK, { host: 'example.net' }, false);
  expect(openAsksOfTask(task.id).map((ask) => ask.id)).toEqual(again.outcome.asks);
  expect(again.outcome.asks).not.toContain(ids['example.net']);
});

test('answering one of two requests keeps the task waiting on the other', async () => {
  const task = createTask({ project_id: project.id, title: 'Two at once' });
  const ids = await heldAsking(task, ['one.example', 'two.example']);
  await run(askAnswer, { id: ids['one.example'], choice: 'task' }, operator);
  expect(getTask(task.id)?.status).toBe('review');
  expect(getAsk(ids['two.example'] ?? '')?.status).toBe('open');
  await run(askAnswer, { id: ids['two.example'], choice: 'task' }, operator);
  expect(getTask(task.id)?.status).toBe('ready');
});

test('a web search in an isolated project asks the person, and later searches follow the answer', async () => {
  const task = createTask({ project_id: project.id, title: 'Find the release' });
  const asking = runOf(task);
  const refused = await guardOf(asking)('WebSearch', { query: 'bun latest release' }, true);
  expect(refused.reason).toBe(m().searchAsked('bun latest release'));
  const [ask] = openAsksOfTask(task.id);
  expect([ask?.kind, ask?.subject]).toEqual(['search', 'bun latest release']);
  noteReport(task.id, { held: { ts: Date.now(), text: 'asks', question: true, asks: asking.outcome.asks } });
  setTask(task.id, { status: 'review' });
  await run(askAnswer, { id: ask?.id ?? '', choice: 'task' }, operator);
  const now = getTask(task.id) ?? task;
  expect(await guardOf(runOf(now))('WebSearch', { query: 'another query' }, true)).toEqual({ allow: true });
  expect((await guardOf(runOf(createTask({ project_id: project.id, title: 'Other' })))('WebSearch', { query: 'x' }, true)).allow).toBe(false);
});
