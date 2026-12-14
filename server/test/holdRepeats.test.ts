import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPipeline, createProject, createTask, END, getTask, noteReport, setSetting, setTask, START, type Stage } from '../src/db.js';
import { noteHold } from '../src/flows/holdRepeats.js';
import { PASS } from '../src/flows/steps.js';
import { taskMessage, taskRunFrom } from '../src/tasks/taskCommands.js';
import { waitingOf } from '../src/people/waiting.js';
import { run } from '../src/platform/command.js';
import { when } from '../src/platform/lifecycle.js';
import { STEP } from '../src/shapes/steps.shared.js';

const operator = { kind: 'operator' } as const;
const folder = mkdtempSync(join(tmpdir(), 'duckdock-repeats-'));
const project = createProject({ name: 'Repeats', repo_path: folder, base_branch: 'main', slots: 1 });
const work: Stage = { id: 'work', name: 'Work', agent_id: '', kind: STEP.work };
const check: Stage = { id: 'check', name: 'Check', agent_id: '', kind: STEP.work };
const flow = createPipeline({ name: 'Two steps', stages: [work, check], edges: [{ from: START, to: work.id, on: PASS }, { from: work.id, to: check.id, on: PASS }, { from: check.id, to: END, on: PASS }] });
const announced: { taskId: string; repeats: number }[] = [];
when('holdRepeated', (event) => { announced.push({ taskId: event.taskId, repeats: event.repeats }); });
beforeAll(() => setSetting('hold_repeat_limit', '2'));
afterAll(() => { setSetting('hold_repeat_limit', ''); rmSync(folder, { recursive: true, force: true }); });

function heldTask(title: string) {
  const task = createTask({ project_id: project.id, title, pipeline_id: flow.id });
  setTask(task.id, { stage_id: work.id, status: 'review' });
  return task;
}
function stops(taskId: string, nodeId: string, text: string) {
  noteReport(taskId, { held: { ts: Date.now(), text } });
  noteHold(taskId, nodeId, text);
}
const repeatsOf = (taskId: string) => getTask(taskId)?.hold_repeats;

test('the same step running out of turns twice counts two repeats', () => {
  const task = heldTask('Turns');
  stops(task.id, work.id, 'Work spent all 80 turns.');
  stops(task.id, work.id, 'Work spent all 80 turns.');
  expect(repeatsOf(task.id)).toBe(2);
});

test('texts that differ only in numbers are one reason', () => {
  const task = heldTask('Numbers');
  stops(task.id, work.id, 'Work spent all 80 turns.');
  stops(task.id, work.id, 'Work spent all 120 turns.');
  expect(repeatsOf(task.id)).toBe(2);
});

test('another reason or another step starts the count again', () => {
  const task = heldTask('Other');
  stops(task.id, work.id, 'Work spent all 80 turns.');
  stops(task.id, work.id, 'The agent asks which database to use.');
  expect(repeatsOf(task.id)).toBe(1);
  stops(task.id, check.id, 'The agent asks which database to use.');
  expect(repeatsOf(task.id)).toBe(1);
});

test('at the limit the task waits as repeated and hold.repeated is announced', () => {
  const task = heldTask('Limit');
  stops(task.id, work.id, 'Work spent all 80 turns.');
  expect(waitingOf(getTask(task.id) ?? task)?.kind).toBe('held');
  stops(task.id, work.id, 'Work spent all 90 turns.');
  expect(waitingOf(getTask(task.id) ?? task)?.kind).toBe('repeated');
  expect(announced).toContainEqual({ taskId: task.id, repeats: 2 });
});

test('repeated comes before held and stopped', () => {
  const task = heldTask('Stopped twice');
  stops(task.id, work.id, 'The run failed: proxy down');
  stops(task.id, work.id, 'The run failed: proxy down');
  setTask(task.id, { status: 'blocked' });
  expect(waitingOf(getTask(task.id) ?? task)?.kind).toBe('repeated');
});

test('answering the person does not reset the count, running again from another step does', () => {
  const task = heldTask('Answer');
  stops(task.id, work.id, 'Work spent all 80 turns.');
  stops(task.id, work.id, 'Work spent all 80 turns.');
  run(taskMessage, { id: task.id, text: 'Take more turns.' }, operator);
  expect(repeatsOf(task.id)).toBe(2);
  setTask(task.id, { status: 'review' });
  run(taskRunFrom, { id: task.id, step: check.id }, operator);
  expect(repeatsOf(task.id)).toBe(0);
  setTask(task.id, { status: 'backlog' });
});
