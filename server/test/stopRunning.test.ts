import { afterEach, expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, createTask, getTask, liveWatchOf, openedByStep, setTask, startWatch, type Task } from '../src/db.js';
import { stopRun, track, untrack, type Active } from '../src/flows/agentRun.js';
import { startWatching } from '../src/hosting/watch.js';
import { run, type Actor } from '../src/platform/command.js';
import { when } from '../src/platform/lifecycle.js';
import { taskDelete, taskStop, taskUpdate } from '../src/tasks/taskCommands.js';
import { taskDiscuss } from '../src/tasks/taskDiscuss.js';
import { taskRestartAt } from '../src/tasks/taskRestart.js';

const project = createProject({ name: 'Stops', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const anna: Actor = { kind: 'operator', person: { id: 'anna', name: 'Anna', effects: ['read', 'write', 'destructive'], manage: true } };
const boris: Actor = { kind: 'operator', person: { id: 'boris', name: 'Boris', effects: ['read', 'write'], manage: false } };
const ended: { taskId: string; how: string }[] = [];
when('runOver', (event) => { ended.push(event); });
startWatching();
const HOUR_MS = 3_600_000;
const SITE = 'https://github.com';
const REPO = 'duck/stops';
let pullNumber = 0;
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

function watched(task: Task): void {
  pullNumber += 1;
  const pull = openedByStep({ site: SITE, repo: REPO, host: 'github', number: pullNumber, url: `${SITE}/${REPO}/pull/${pullNumber}`, head_ref: `swim-${pullNumber}`, title: task.title }, task.id);
  startWatch(task.id, pull.id, Date.now() + HOUR_MS);
}

const stopPipeline = createPipeline({ name: 'Two steps', stages: [{ id: 'build', name: 'Build', kind: 'agent', agent_id: '' }, { id: 'check', name: 'Check', kind: 'agent', agent_id: '' }], edges: [] });
const stops: [string, (task: Task, actor: Actor) => unknown][] = [
  ['task.stop', (task, actor) => run(taskStop, { id: task.id }, actor)],
  ['task.update to the backlog', (task, actor) => run(taskUpdate, { id: task.id, status: 'backlog' }, actor)],
  ['task.discuss', (task, actor) => run(taskDiscuss, { ids: [task.id] }, actor)],
];
const everyStop: [string, (task: Task, actor: Actor) => unknown][] = [
  ...stops,
  ['task.restart_at', (task, actor) => run(taskRestartAt, { id: task.id, step: 'Build' }, actor)],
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
  const { task, run: state } = working('Restart a running task', { pipeline_id: stopPipeline.id, stage_id: 'check' });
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

for (const [name, stop] of everyStop) {
  test(`${name} on a task waiting in place says once that its run is over and ends its pull request watch`, () => {
    const task = waiting(`Waits on a watch: ${name}`, { pipeline_id: stopPipeline.id, stage_id: 'check' });
    watched(task);
    stop(task, anna);
    expect(ended).toEqual([{ taskId: task.id, how: 'stopped' }]);
    expect(liveWatchOf(task.id)).toBeUndefined();
    expect(getTask(task.id)?.wake).toBeNull();
  });
}

test('task.stop moves a task waiting in place to blocked', () => {
  const task = waiting('Waits for checks');
  expect(run(taskStop, { id: task.id }, anna)).toEqual({ stopped: true });
  expect(getTask(task.id)?.status).toBe('blocked');
});

test('task.stop on a task that is not running changes nothing', () => {
  const task = createTask({ project_id: project.id, title: 'Only queued' });
  setTask(task.id, { status: 'ready' }, false);
  expect(run(taskStop, { id: task.id }, anna)).toEqual({ stopped: false });
  expect(getTask(task.id)?.status).toBe('ready');
  expect(ended).toEqual([]);
});

test('a task stopped while waiting in place and queued again does not sleep until its old wake', () => {
  const task = waiting('Waits on a join');
  run(taskUpdate, { id: task.id, status: 'backlog' }, anna);
  run(taskUpdate, { id: task.id, status: 'ready' }, anna);
  expect(getTask(task.id)?.status).toBe('ready');
  expect(getTask(task.id)?.wake).toBeNull();
});

test('stopping a task waiting for a task it called stops the called task too, even when that one waits in place', () => {
  const caller = waiting('Waits on a called task');
  const called = waiting('Called and waiting on a watch', { called_by: caller.id });
  watched(called);
  run(taskStop, { id: caller.id }, anna);
  expect(getTask(called.id)?.status).toBe('blocked');
  expect(ended).toHaveLength(2);
  expect(ended).toContainEqual({ taskId: caller.id, how: 'stopped' });
  expect(ended).toContainEqual({ taskId: called.id, how: 'stopped' });
  expect(liveWatchOf(called.id)).toBeUndefined();
});

test('deleting a running task stops its run and says once that it was deleted', async () => {
  const { task, run: state } = working('Deleted while running');
  await run(taskDelete, { id: task.id }, anna);
  expect(state.abort.signal.aborted).toBe(true);
  expect(ended).toEqual([{ taskId: task.id, how: 'deleted' }]);
});

test('deleting a task waiting in place ends its watch and says once that it was deleted', async () => {
  const task = waiting('Deleted while waiting');
  watched(task);
  await run(taskDelete, { id: task.id }, anna);
  expect(ended).toEqual([{ taskId: task.id, how: 'deleted' }]);
});

test('a step that stops a task of its own, such as a called or a forked one, says too that its run is over', () => {
  const { task, run: state } = working('Called by another task');
  expect(stopRun(task.id)).toBe(true);
  expect(state.abort.signal.aborted).toBe(true);
  expect(ended).toEqual([{ taskId: task.id, how: 'stopped' }]);
  expect(stopRun(task.id)).toBe(false);
  expect(ended).toHaveLength(1);
});
