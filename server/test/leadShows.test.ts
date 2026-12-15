import { afterEach, expect, test } from 'bun:test';
import { createProject } from '../src/db.js';
import { onEvery, type Announced } from '../src/platform/bus.js';
import { run, type Actor } from '../src/platform/command.js';
import { taskCreate, taskMessage, taskUpdate } from '../src/tasks/taskCommands.js';

const project = createProject({ name: 'Shows', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const lead: Actor = { kind: 'lead', projectId: project.id, mode: 'auto' };
const operator: Actor = { kind: 'operator' };

let stop = () => {};
afterEach(() => stop());
function pointsOf(work: () => void): Announced[] {
  const seen: Announced[] = [];
  stop = onEvery((event) => { if (event.type === 'point') seen.push(event); });
  work();
  stop();
  return seen;
}

test('a task the lead agent creates is announced with the values it typed, for the screen to replay', () => {
  let id = '';
  const points = pointsOf(() => { id = run(taskCreate, { project_id: project.id, title: 'Write the release notes', description: 'From the changelog.' }, lead).id; });
  expect(points).toHaveLength(1);
  expect(points[0]).toMatchObject({ kind: 'task', id, act: 'creates', command: 'task.create', input: { title: 'Write the release notes', description: 'From the changelog.' } });
});

test('a change and instructions the lead agent writes into a task carry what it wrote', () => {
  const made = run(taskCreate, { project_id: project.id, title: 'Draft' }, operator);
  const changed = pointsOf(() => run(taskUpdate, { id: made.id, title: 'Draft the plan', description: 'Two pages.' }, lead));
  expect(changed[0]).toMatchObject({ kind: 'task', id: made.id, act: 'changes', command: 'task.update', input: { title: 'Draft the plan', description: 'Two pages.' } });
  const told = pointsOf(() => run(taskMessage, { id: made.id, text: 'Keep it short.' }, lead));
  expect(told[0]).toMatchObject({ kind: 'task', id: made.id, act: 'writes', command: 'task.message', input: { text: 'Keep it short.' } });
});

test('what a person does is not replayed to them', () => {
  expect(pointsOf(() => run(taskCreate, { project_id: project.id, title: 'Mine' }, operator))).toHaveLength(0);
});
