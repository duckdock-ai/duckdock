import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { DENIALS_IN_A_ROW, DENIALS_IN_ALL, guardOf } from '../src/flows/agentLimits.js';
import { conclude } from '../src/flows/agentEnd.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { run } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { askAnswer } from '../src/flows/permissionCommands.js';
import { createProject, createTask, getProject, getTask, listEvents, noteReport, openAsksOfTask, setTask, taskReport, type Stage, type Task } from '../src/db.js';
import { RESULT } from '../src/shapes/stepResult.shared.js';
import { runSpend } from '../src/agents/runSpend.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-denial-pause-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const operator = { kind: 'operator' } as const;
const project = createProject({ name: 'Denials', repo_path: copy, base_branch: 'main', slots: 1 });
const stage: Stage = { id: 's1', name: 'Coder', agent_id: '', kind: 'work' };
const PUSH = { command: 'git -C . push origin main' };
const LOOK = { command: 'ls' };

function runOf(task: Task): AgentRun {
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}
async function pausedAsk(task: Task): Promise<string> {
  const paused = runOf(task);
  const guard = guardOf(paused);
  for (let i = 0; i < DENIALS_IN_A_ROW; i += 1) await guard('Bash', PUSH, true);
  noteReport(task.id, { held: { ts: Date.now(), text: 'refused again and again', question: true, asks: paused.outcome.asks } });
  setTask(task.id, { status: 'review' });
  return paused.outcome.asks[0] ?? '';
}

test(`${DENIALS_IN_A_ROW} refusals in a row stop the run and hold the task with the refused actions`, async () => {
  const task = createTask({ project_id: project.id, title: 'Ship it' });
  const agentRun = runOf(task);
  const guard = guardOf(agentRun);
  for (let i = 1; i < DENIALS_IN_A_ROW; i += 1) expect((await guard('Bash', PUSH, true)).reason).toBe(m().denyGitPush);
  expect(agentRun.outcome.pausedFor).toEqual([]);
  const last = await guard('Bash', PUSH, true);
  expect(last.reason).toContain(m().denialsPaused);
  expect(agentRun.outcome.pausedFor).toHaveLength(DENIALS_IN_A_ROW);
  expect(agentRun.outcome.pausedFor[0]).toContain('git -C . push origin main');
  expect((await guard('Read', { file_path: join(copy, 'a.txt') }, true)).reason).toBe(m().denialsPaused);
  const held = await conclude(task, agentRun);
  expect(held).toEqual(expect.objectContaining({ kind: RESULT.holds, question: true, asks: agentRun.outcome.asks }));
  expect(openAsksOfTask(task.id).map((ask) => ask.kind)).toEqual(['pause']);
});

test(`an allowed action resets the run of refusals, but ${DENIALS_IN_ALL} in all still stop the run`, async () => {
  const agentRun = runOf(createTask({ project_id: project.id, title: 'Keep trying' }));
  const guard = guardOf(agentRun);
  for (let i = 1; i < DENIALS_IN_ALL; i += 1) {
    await guard('Bash', PUSH, true);
    if (i % (DENIALS_IN_A_ROW - 1) === 0) expect((await guard('Bash', LOOK, true)).allow).toBe(true);
  }
  expect(agentRun.outcome.pausedFor).toEqual([]);
  await guard('Bash', PUSH, true);
  expect(agentRun.outcome.pausedFor.length).toBeGreaterThan(0);
});

test('the person continues, returns with a note or stops a held task', async () => {
  const going = createTask({ project_id: project.id, title: 'Continue' });
  await run(askAnswer, { id: await pausedAsk(going), choice: 'once' }, operator);
  expect(getTask(going.id)?.status).not.toBe('review');
  expect(listEvents(going.id).some((one) => one.text === m().denialsContinue)).toBe(true);
  expect(taskReport(getTask(going.id) ?? going).held).toBeNull();

  const back = createTask({ project_id: project.id, title: 'Return' });
  const backAsk = await pausedAsk(back);
  expect(() => run(askAnswer, { id: backAsk, choice: 'refuse' }, operator)).toThrow(m().denialsNoteRequired);
  await run(askAnswer, { id: backAsk, choice: 'refuse', note: 'Open a pull request instead.' }, operator);
  expect(listEvents(back.id).some((one) => one.text.includes('Open a pull request instead.'))).toBe(true);

  const stopped = createTask({ project_id: project.id, title: 'Stop' });
  const stopAsk = await pausedAsk(stopped);
  await run(askAnswer, { id: stopAsk, choice: 'stop' }, operator);
  expect(getTask(stopped.id)?.status).toBe('blocked');
  expect(listEvents(stopped.id).some((one) => one.text === m().denialsStopped)).toBe(true);
  expect(() => run(askAnswer, { id: stopAsk, choice: 'once' }, operator)).toThrow(m().ask.notOpen);
});
