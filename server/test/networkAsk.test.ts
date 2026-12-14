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
import { taskAccess } from '../src/tasks/taskCommands.js';
import { createProject, createTask, getProject, getTask, listEvents, noteReport, setTask, taskReport, type Stage, type Task } from '../src/db.js';
import { RESULT } from '../src/shapes/stepResult.shared.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-network-ask-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Research', repo_path: copy, base_branch: 'main', slots: 1 });
const stage: Stage = { id: 's1', name: 'Research', agent_id: '', kind: 'work' };

function runOf(task: Task): AgentRun {
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null };
  return { task, at, type: { readOnly: true } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}

function holdAsDispatcherDoes(task: Task, hosts: string[]) {
  noteReport(task.id, { held: { ts: Date.now(), text: 'asks', question: true, hosts } });
  setTask(task.id, { status: 'review' });
}

test('a refused host becomes a request to the person, and the agent is told to stop instead of working around it', async () => {
  const task = createTask({ project_id: project.id, title: 'Read the reference' });
  const agentRun = runOf(task);
  const guard = guardOf(agentRun);
  const refused = await guard(NETWORK_ASK, { host: 'github.com' }, false);
  expect(refused.allow).toBe(false);
  expect(refused.reason).toContain('End your turn now');
  expect(agentRun.outcome.hosts).toEqual(['github.com']);
  const after = await guard('Bash', { command: 'find ~ -name reference' }, true);
  expect(after.allow).toBe(false);
  expect(after.reason).toContain('github.com');
  const held = await conclude(task, agentRun);
  expect(held).toEqual(expect.objectContaining({ kind: RESULT.holds, question: true, hosts: ['github.com'] }));
});

test('allowing for the task opens the host for the next run of that task only and resumes it', async () => {
  const task = createTask({ project_id: project.id, title: 'Clone it' });
  holdAsDispatcherDoes(task, ['github.com']);
  await run(taskAccess, { id: task.id, host: 'github.com', choice: 'task' }, operator);
  const now = getTask(task.id) ?? task;
  expect(now.status).not.toBe('review');
  expect(listEvents(task.id).some((one) => one.text.includes('opened github.com for this task'))).toBe(true);
  expect(hostsFor(runOf(now))).toContain('github.com');
  expect(await guardOf(runOf(now))(NETWORK_ASK, { host: 'github.com' }, false)).toEqual({ allow: true });
  expect(hostsFor(runOf(createTask({ project_id: project.id, title: 'Another' })))).not.toContain('github.com');
});

test('allowing for the project adds the host to the project, refusing keeps it closed without asking again', async () => {
  const task = createTask({ project_id: project.id, title: 'Two hosts' });
  holdAsDispatcherDoes(task, ['registry.npmjs.org', 'example.com']);
  await run(taskAccess, { id: task.id, host: 'registry.npmjs.org', choice: 'project' }, operator);
  expect(getTask(task.id)?.status).toBe('review');
  expect(getProject(project.id)?.hosts).toContain('registry.npmjs.org');
  await run(taskAccess, { id: task.id, host: 'example.com', choice: 'refuse' }, operator);
  const now = getTask(task.id) ?? task;
  expect(now.status).not.toBe('review');
  expect(taskReport(now).access?.refused).toEqual(['example.com']);
  const again = runOf(now);
  expect((await guardOf(again)(NETWORK_ASK, { host: 'example.com' }, false)).reason).toContain('refused');
  expect(again.outcome.hosts).toEqual([]);
  expect(() => run(taskAccess, { id: now.id, host: 'example.com', choice: 'task' }, operator)).toThrow();
});
