import './kit/core.js';
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createProject, getTask, listAgents, listEvents, listMemory, setTask } from '../src/db.js';
import { machineOwner } from '../src/people/people.ee.js';
import { run } from '../src/platform/command.js';
import { taskCreate, taskMessage, taskUpdate } from '../src/tasks/taskCommands.js';
import { taskApprove } from '../src/tasks/reviewCommands.js';
import { MOVER, readMove, STATUS_EVENT } from '../src/shapes/taskMoves.shared.js';
import { shown } from '../src/tasks/taskView.js';

const project = createProject({ name: 'Moves', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-moves-')), base_branch: 'main', slots: 0 });
const person = { kind: 'operator' as const };
const lead = { kind: 'lead' as const, projectId: project.id };
const named = (name: string) => listAgents().find((a) => a.name === name)?.id ?? '';
const moves = (id: string) => listEvents(id).filter((e) => e.kind === STATUS_EVENT).map((e) => readMove(e.detail));

test('a person moving a task writes who, from and to into its history', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Park it' }, person);
  run(taskUpdate, { id: task.id, status: 'ready' }, person);
  run(taskUpdate, { id: task.id, status: 'backlog' }, person);
  expect(moves(task.id)).toEqual([
    { from: 'backlog', to: 'ready', by: MOVER.person, why: '', skips: false, person: true, behalf: '' },
    { from: 'ready', to: 'backlog', by: MOVER.person, why: '', skips: false, person: true, behalf: '' },
  ]);
});

test('a task the lead agent creates and starts is marked as the lead agent\'s, and so is the move', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'From the lead', start: true, route_reason: 'small edit' }, lead);
  expect(getTask(task.id)?.origin).toBe('lead');
  expect(moves(task.id)).toEqual([{ from: 'backlog', to: 'ready', by: MOVER.lead, why: expect.any(String), skips: false, person: false, behalf: '' }]);
});

test('a person cannot drop a task where only agents put it, and a drop into Done says it skips the merge', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Half done', agent_id: named('Coder') }, person);
  expect(() => run(taskUpdate, { id: task.id, status: 'running' }, person)).toThrow();
  expect(() => run(taskUpdate, { id: task.id, status: 'review' }, person)).toThrow();
  setTask(task.id, { branch: 'duckdock/half-done' }, false);
  expect(shown(getTask(task.id) ?? task).skips_delivery).toBe(true);
  run(taskUpdate, { id: task.id, status: 'done' }, person);
  expect(moves(task.id).at(-1)).toMatchObject({ from: 'backlog', to: 'done', by: MOVER.person, skips: true });
});

test('a move DuckDock makes is signed by DuckDock, and accepting is signed by the person who accepted', async () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Read only', agent_id: named('Researcher') }, person);
  setTask(task.id, { status: 'review', stage_id: '$human' });
  expect(moves(task.id).at(-1)).toMatchObject({ from: 'backlog', to: 'review', by: MOVER.dock });
  await run(taskApprove, { id: task.id }, person);
  expect(moves(task.id).at(-1)).toMatchObject({ from: 'review', to: 'done', by: MOVER.person });
});

test('a message to a stopped task restarts it and says so in the history', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Stopped one' }, person);
  setTask(task.id, { status: 'blocked' });
  run(taskMessage, { id: task.id, text: 'go on' }, person);
  expect(moves(task.id).at(-1)).toMatchObject({ from: 'blocked', to: 'ready', by: MOVER.person });
  expect(moves(task.id).at(-1)?.why).not.toBe('');
});

test('a decision a person explains is logged and kept as a page under the person\'s name', async () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Explained', agent_id: named('Researcher') }, person);
  setTask(task.id, { status: 'review', stage_id: '$human' });
  await run(taskApprove, { id: task.id, why: 'the answer matches the code' }, person);
  const page = listMemory(project.id).find((one) => one.kind === 'decision' && one.title.includes('Explained'));
  expect(page?.author).toBe(machineOwner().name);
  expect(page?.body).toContain(machineOwner().name);
  expect(page?.body).not.toContain(MOVER.person);
});
