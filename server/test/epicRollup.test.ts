import { expect, test } from 'bun:test';
import { createProject, getTask, listEvents, setTask } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { tasksUpdate } from '../src/tasks/taskBulk.js';
import { epicState } from '../src/shapes/taskStates.shared.js';
import { STATUS_EVENT } from '../src/shapes/taskMoves.shared.js';

const project = createProject({ name: 'Rollup', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const anna: Actor = { kind: 'operator', person: { id: 'anna', name: 'Anna', effects: ['read', 'write', 'destructive'], manage: true } };
const lead: Actor = { kind: 'lead', projectId: project.id, mode: 'auto' };
const epicWith = (count: number) => {
  const epic = run(taskCreate, { project_id: project.id, title: `Epic of ${count}`, kind: 'epic' }, anna);
  const tasks = Array.from({ length: count }, (_, i) => run(taskCreate, { project_id: project.id, title: `Part ${i}`, parent_id: epic.id }, anna).id);
  return { epic: epic.id, tasks };
};
const moves = (id: string) => listEvents(id).filter((e) => e.kind === STATUS_EVENT);

test('the epic column follows its tasks, by one rule', () => {
  expect(epicState([])).toBeNull();
  expect(epicState([{ status: 'backlog' }, { status: 'ready' }])).toBe('backlog');
  expect(epicState([{ status: 'backlog' }, { status: 'running' }])).toBe('running');
  expect(epicState([{ status: 'done' }, { status: 'review' }])).toBe('running');
  expect(epicState([{ status: 'done' }, { status: 'done' }, { status: 'backlog', archived: 1 }])).toBe('done');
  expect(epicState([{ status: 'done' }, { status: 'backlog' }])).toBe('running');
  expect(epicState([{ status: 'blocked' }, { status: 'backlog' }])).toBe('blocked');
});

test('an epic goes In progress when one of its tasks starts, Done when all are done, and back when one reopens; its history has a line only when its column changes', () => {
  const { epic, tasks: [first = '', second = ''] } = epicWith(2);
  expect(getTask(epic)?.epic_state).toBe('backlog');
  const before = moves(epic).length;
  setTask(first, { status: 'ready' });
  expect(getTask(epic)?.epic_state).toBe('backlog');
  expect(moves(epic)).toHaveLength(before);
  setTask(first, { status: 'running' });
  expect(getTask(epic)?.epic_state).toBe('running');
  expect(getTask(epic)?.status).toBe('backlog');
  expect(moves(epic)).toHaveLength(before + 1);
  run(tasksUpdate, { ids: [first, second], status: 'done' }, anna);
  expect(getTask(epic)?.epic_state).toBe('done');
  expect(getTask(epic)?.status).toBe('done');
  expect(moves(epic)).toHaveLength(before + 2);
  run(tasksUpdate, { ids: [second], status: 'backlog' }, lead);
  expect(getTask(epic)?.epic_state).toBe('running');
  expect(getTask(epic)?.status).toBe('backlog');
});

test('an epic with no tasks keeps its own column, and nobody moves an epic against its tasks', () => {
  const { epic } = epicWith(0);
  expect(getTask(epic)?.epic_state ?? null).toBeNull();
  const { epic: held, tasks: [part = ''] } = epicWith(1);
  setTask(part, { status: 'running' });
  expect(run(tasksUpdate, { ids: [held], status: 'done' }, anna).results[0]?.ok).toBe(false);
  expect(run(tasksUpdate, { ids: [held], status: 'backlog' }, lead).results[0]?.ok).toBe(false);
  expect(getTask(held)?.epic_state).toBe('running');
});
