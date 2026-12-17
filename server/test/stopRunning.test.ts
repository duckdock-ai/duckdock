import { afterEach, expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, createTask, getTask, liveWatchOf, openedByStep, setTask, startWatch, type Task } from '../src/db.js';
import { stopRun, track, untrack, type Active } from '../src/flows/agentRun.js';
import { startWatching } from '../src/hosting/watch.js';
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
startWatching();
const HOUR_MS = 3_600_000;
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

function waiting(title: string, more: Partial<Task> = {}): Task {
  const task = createTask({ project_id: project.id, title, ...more });
  return setTask(task.id, { status: 'running', wake: Date.now() + HOUR_MS, ...more }, false) ?? task;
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

test('task.stop on a task waiting in place moves it to blocked, ends its watch and says once that its run is over', () => {
  const task = waiting('Waits on a watch');
  const pull = openedByStep({ site: 'https://github.com', repo: 'duck/stops', host: 'github', number: 1, url: 'https://github.com/duck/stops/pull/1', head_ref: 'swim', title: task.title }, task.id);
  startWatch(task.id, pull.id, Date.now() + HOUR_MS);
  expect(run(taskStop, { id: task.id }, anna)).toEqual({ stopped: true });
  expect(getTask(task.id)?.status).toBe('blocked');
  expect(liveWatchOf(task.id)).toBeUndefined();
  expect(ended).toEqual([{ taskId: task.id, how: 'stopped' }]);
});

test('a task waiting in place that a person moves back and queues again says its run is over and does not sleep until its old wake', () => {
  const task = waiting('Waits on a join');
  run(taskUpdate, { id: task.id, status: 'backlog' }, anna);
  run(taskUpdate, { id: task.id, status: 'ready' }, anna);
  expect(ended).toEqual([{ taskId: task.id, how: 'stopped' }]);
  expect(getTask(task.id)?.wake).toBeNull();
});

test('stopping a task waiting for a task it called stops the called task too', () => {
  const caller = waiting('Waits on a called task');
  const called = waiting('Called and waiting', { called_by: caller.id });
  run(taskStop, { id: caller.id }, anna);
  expect(getTask(called.id)?.status).toBe('blocked');
  expect(ended).toContainEqual({ taskId: called.id, how: 'stopped' });
});

test('a step that stops a task of its own, such as a called or a forked one, says too that its run is over', () => {
  const { task, run: state } = working('Called by another task');
  expect(stopRun(task.id)).toBe(true);
  expect(state.abort.signal.aborted).toBe(true);
  expect(ended).toEqual([{ taskId: task.id, how: 'stopped' }]);
  expect(stopRun(task.id)).toBe(false);
  expect(ended).toHaveLength(1);
});
