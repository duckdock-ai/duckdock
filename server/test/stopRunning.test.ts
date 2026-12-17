import { afterEach, expect, test } from 'bun:test';
import { createPipeline, createProject, createTask, getTask, setTask, type Task } from '../src/db.js';
import { stopRun, track, untrack, type Active } from '../src/flows/agentRun.js';
import { run, type Actor } from '../src/platform/command.js';
import { when } from '../src/platform/lifecycle.js';
import { taskStop, taskUpdate } from '../src/tasks/taskCommands.js';
import { taskDiscuss } from '../src/tasks/taskDiscuss.js';
import { taskRestartAt } from '../src/tasks/taskRestart.js';

const project = createProject({ name: 'Stops', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const anna: Actor = { kind: 'operator', person: { id: 'anna', name: 'Anna', effects: ['read', 'write', 'destructive'], manage: true } };
const boris: Actor = { kind: 'operator', person: { id: 'boris', name: 'Boris', effects: ['read', 'write'], manage: false } };
const ended: { taskId: string; how: string }[] = [];
when('runOver', (event) => { ended.push(event); });
const live: [string, Active][] = [];
afterEach(() => {
  for (const [taskId, state] of live.splice(0)) untrack(taskId, state);
  ended.length = 0;
});

function working(title: string, more: Partial<Task> = {}): { task: Task; run: Active } {
  const task = createTask({ project_id: project.id, title, ...more });
  setTask(task.id, { status: 'running', ...more }, false);
  const state: Active = { abort: new AbortController(), runId: `run-${title}`, detached: false, timedOut: false };
  track(task.id, state);
  live.push([task.id, state]);
  return { task: getTask(task.id) ?? task, run: state };
}

const stops: [string, (task: Task, actor: Actor) => unknown][] = [
  ['task.stop', (task, actor) => run(taskStop, { id: task.id }, actor)],
  ['task.update to the backlog', (task, actor) => run(taskUpdate, { id: task.id, status: 'backlog' }, actor)],
  ['task.discuss', (task, actor) => run(taskDiscuss, { ids: [task.id] }, actor)],
];

for (const [name, stop] of stops) {
  test(`${name} stops the run and says once that the run is over`, () => {
    const { task, run: state } = working(name);
    stop(task, anna);
    expect(state.abort.signal.aborted).toBe(true);
    expect(ended).toEqual([{ taskId: task.id, how: 'stopped' }]);
  });
}

test('task.restart_at stops the run and says once that the run is over', () => {
  const pipeline = createPipeline({ name: 'Two steps', stages: [{ id: 'build', name: 'Build', kind: 'agent', agent_id: '' }, { id: 'check', name: 'Check', kind: 'agent', agent_id: '' }], edges: [] });
  const { task, run: state } = working('Restart a running task', { pipeline_id: pipeline.id, stage_id: 'check' });
  run(taskRestartAt, { id: task.id, step: 'Build' }, anna);
  expect(state.abort.signal.aborted).toBe(true);
  expect(ended).toEqual([{ taskId: task.id, how: 'stopped' }]);
});

test('a person whose role may not stop agents cannot stop a running task by moving or restarting it, and the run goes on', () => {
  const { task, run: state } = working('Not Boris to stop');
  expect(() => run(taskUpdate, { id: task.id, status: 'backlog' }, boris)).toThrow('Your role does not allow this');
  expect(run(taskDiscuss, { ids: [task.id] }, boris).results[0]?.ok).toBe(false);
  expect(state.abort.signal.aborted).toBe(false);
  expect(ended).toEqual([]);
  expect(getTask(task.id)?.status).toBe('running');
});

test('a running task with no live run is moved without a run-over event', () => {
  const task = createTask({ project_id: project.id, title: 'Waiting on a call' });
  setTask(task.id, { status: 'running' }, false);
  run(taskUpdate, { id: task.id, status: 'backlog' }, anna);
  expect(getTask(task.id)?.status).toBe('backlog');
  expect(ended).toEqual([]);
});

test('a step that stops a task of its own, such as a called or a forked one, says too that its run is over', () => {
  const { task, run: state } = working('Called by another task');
  expect(stopRun(task.id)).toBe(true);
  expect(state.abort.signal.aborted).toBe(true);
  expect(ended).toEqual([{ taskId: task.id, how: 'stopped' }]);
  expect(stopRun(task.id)).toBe(false);
  expect(ended).toHaveLength(1);
});
