import { expect, test } from 'bun:test';
import { z } from 'zod';
import { taskUpdate } from '../src/tasks/taskCommands.js';
import { run } from '../src/platform/command.js';
import { createProject, createTask, getTask, setTask } from '../src/db.js';
import { repository } from './kit/git.js';

const project = createProject({ name: 'Epics', repo_path: repository({ 'README.md': 'epics\n' }), base_branch: 'main', slots: 1 });
const lead = { kind: 'lead', projectId: project.id, mode: 'auto' } as const;
const queuedShape = z.object({ queued: z.array(z.object({ id: z.string(), title: z.string(), waits_for: z.array(z.string()) })) });

function plan() {
  const epic = createTask({ project_id: project.id, title: 'Todo app', kind: 'epic' });
  const [first, second, third] = ['Scaffold', 'Logic', 'Page'].map((title) => createTask({ project_id: project.id, title, parent_id: epic.id }));
  if (!first || !second || !third) throw new Error('plan');
  setTask(second.id, { needs: JSON.stringify([first.id]) });
  setTask(third.id, { needs: JSON.stringify([second.id]) });
  return { epic, steps: [first, second, third] };
}

test('starting an epic queues every step still in the backlog, each waiting for the one it needs', () => {
  const { epic, steps } = plan();
  const answer = queuedShape.parse(run(taskUpdate, { id: epic.id, status: 'ready' }, lead));
  const [first, ...later] = steps.map((step) => getTask(step.id)?.status);
  expect(['ready', 'running']).toContain(first ?? '');
  expect(later).toEqual(['ready', 'ready']);
  expect(answer.queued.map((one) => [one.title, one.waits_for])).toEqual([['Scaffold', []], ['Logic', ['Scaffold']], ['Page', ['Logic']]]);
});

test('starting an epic leaves its finished and running steps where they are', () => {
  const { epic, steps: [first, second] } = plan();
  if (!first || !second) throw new Error('plan');
  setTask(first.id, { status: 'done' });
  const answer = queuedShape.parse(run(taskUpdate, { id: epic.id, status: 'ready' }, lead));
  expect(getTask(first.id)?.status).toBe('done');
  expect(answer.queued.map((one) => [one.title, one.waits_for])).toEqual([['Logic', []], ['Page', ['Logic']]]);
});

test('an epic is still not parked or rerouted as a whole', () => {
  const { epic } = plan();
  expect(() => run(taskUpdate, { id: epic.id, status: 'backlog' }, lead)).toThrow('An epic is not moved');
});
