import './kit/core.js';
import { afterAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, decisionsOfTask, getTask } from '../src/db.js';
import { END, PASS, START } from '../src/shapes/pipeline.shared.js';
import { CommandError, run, type Actor } from '../src/platform/command.js';
import { ACCEPT_UNDO_MS, acceptDue, taskAcceptNow, taskAcceptUndo, taskApprove } from '../src/tasks/reviewCommands.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { shown } from '../src/tasks/taskView.js';
import { repository } from './kit/git.js';
import { until } from './kit/wait.js';

const WAIT_MS = 10_000;
const person: Actor = { kind: 'operator', person: { id: 'p1', name: 'Ann', effects: ['read', 'write', 'destructive'], manage: true } };
const repo = repository({ 'README.md': 'x\n' });
afterAll(() => rmSync(repo, { recursive: true, force: true }));

const project = createProject({ name: 'Window', repo_path: repo, base_branch: 'main', slots: 2 });
const decide = createPipeline({ name: 'Decide', stages: [{ id: 'person', name: 'Person decides', kind: 'human', agent_id: '', settings: {} }], edges: [{ from: START, to: 'person', on: PASS }, { from: 'person', to: END, on: PASS }] });

async function waitingTask(title: string) {
  const task = run(taskCreate, { project_id: project.id, title, pipeline: decide.id, start: true }, person);
  await until(async () => (getTask(task.id)?.status === 'review' ? true : undefined), WAIT_MS, 'the task to wait for the person');
  return task.id;
}
const accepted = (id: string) => decisionsOfTask(id).filter((d) => d.kind === 'accepted').length;

test('an accept with an undo window is kept by the server and carried out when the window ends, with no browser', async () => {
  const id = await waitingTask('Kept by the server');
  await run(taskApprove, { id, undoable: true }, person);
  const held = getTask(id);
  expect(held?.status).toBe('review');
  expect(held && shown(held).accepting).toBeGreaterThan(Date.now());
  await acceptDue(Date.now() + ACCEPT_UNDO_MS);
  await until(async () => (getTask(id)?.status === 'done' ? true : undefined), WAIT_MS, 'the accept to be carried out');
  expect(accepted(id)).toBe(1);
  const done = getTask(id);
  expect(done && shown(done).accepting).toBeNull();
});

test('undo inside the window leaves the task waiting and logs no decision', async () => {
  const id = await waitingTask('Taken back');
  await run(taskApprove, { id, undoable: true }, person);
  await run(taskAcceptUndo, { id }, person);
  await acceptDue(Date.now() + ACCEPT_UNDO_MS);
  const task = getTask(id);
  expect(task?.status).toBe('review');
  expect(task && shown(task).accepting).toBeNull();
  expect(accepted(id)).toBe(0);
  expect(() => run(taskAcceptUndo, { id }, person)).toThrow(CommandError);
});

test('now carries the held accept out at once, and a second accept inside the window is refused', async () => {
  const id = await waitingTask('Now');
  await run(taskApprove, { id, undoable: true }, person);
  await expect(run(taskApprove, { id }, person)).rejects.toBeInstanceOf(CommandError);
  await run(taskAcceptNow, { id }, person);
  await until(async () => (getTask(id)?.status === 'done' ? true : undefined), WAIT_MS, 'the accept to be carried out');
  expect(accepted(id)).toBe(1);
});
