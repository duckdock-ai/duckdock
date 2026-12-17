import { afterEach, expect, test } from 'bun:test';
import { createProject, getTask, listEvents, setTask, type Status } from '../src/db.js';
import { onEvery, type Announced } from '../src/platform/bus.js';
import { when } from '../src/platform/lifecycle.js';
import { CommandError, run, type Actor } from '../src/platform/command.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { tasksUpdate } from '../src/tasks/taskBulk.js';
import { STATUS_EVENT, readMove } from '../src/shapes/taskMoves.shared.js';

const project = createProject({ name: 'Bulk', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const operator: Actor = { kind: 'operator' };
const lead: Actor = { kind: 'lead', projectId: project.id, mode: 'auto' };
const made = (title: string, status: Status) => {
  const task = run(taskCreate, { project_id: project.id, title }, operator);
  if (status !== 'backlog') setTask(task.id, { status }, false);
  return task.id;
};
const lastMove = (id: string) => readMove(listEvents(id).findLast((e) => e.kind === STATUS_EVENT)?.detail);

let stop = () => {};
afterEach(() => stop());

test('a person moves many tasks to the backlog at once; each move is written in its own history and a task the rule keeps where it is says why', () => {
  const queued = made('Queued one', 'ready');
  const working = made('Working one', 'running');
  const parked = made('Already parked', 'backlog');
  const answer = run(tasksUpdate, { ids: [queued, working, parked, 'missing'], status: 'backlog' }, operator);
  expect(answer.results.map((r) => [r.id, r.ok])).toEqual([[queued, true], [working, true], [parked, true], ['missing', false]]);
  expect(listEvents(parked).filter((e) => e.kind === STATUS_EVENT)).toHaveLength(0);
  expect(answer.results[3]?.error).toBeTruthy();
  expect(getTask(queued)?.status).toBe('backlog');
  expect(getTask(working)?.status).toBe('backlog');
  expect(lastMove(queued)).toMatchObject({ from: 'ready', to: 'backlog', person: true });
  expect(lastMove(working)).toMatchObject({ from: 'running', to: 'backlog', person: true });
});

test('an empty list of tasks, or a patch that changes nothing, is refused', () => {
  expect(() => run(tasksUpdate, { ids: [], status: 'ready' }, operator)).toThrow(CommandError);
  expect(() => run(tasksUpdate, { ids: [made('Untouched', 'ready')] }, operator)).toThrow(CommandError);
});

test('archive comes before the status: finished tasks go to the archive, an unfinished one is named with the reason and the rest still go', () => {
  const finished = made('Finished', 'done');
  const other = made('Also finished', 'done');
  const open = made('Not finished', 'ready');
  const answer = run(tasksUpdate, { ids: [finished, open, other], archived: true }, operator);
  expect(answer.results.map((r) => r.ok)).toEqual([true, false, true]);
  expect(getTask(finished)?.archived).toBeTruthy();
  expect(getTask(other)?.archived).toBeTruthy();
  expect(getTask(open)?.archived).toBeFalsy();
});

test('the lead agent moves only where the rule lets it, and the screen is pointed at every task it moved', () => {
  const working = made('Lead parks it', 'running');
  const queued = made('Lead cannot finish it', 'ready');
  const seen: Announced[] = [];
  stop = onEvery((event) => { if (event.type === 'point') seen.push(event); });
  const parked = run(tasksUpdate, { ids: [working], status: 'backlog' }, lead);
  const finished = run(tasksUpdate, { ids: [queued], status: 'done' }, lead);
  expect(parked.results[0]?.ok).toBe(true);
  expect(finished.results[0]?.ok).toBe(false);
  expect(getTask(queued)?.status).toBe('ready');
  expect(lastMove(working)).toMatchObject({ from: 'running', to: 'backlog', by: 'lead' });
  expect(seen.map((p) => 'id' in p && p.id)).toEqual([working]);
  expect(seen[0]).toMatchObject({ kind: 'task', act: 'changes', command: 'tasks.update' });
});

test('two people with two roles: each task is checked against the person who moves it, and the history names who moved it', () => {
  const anna: Actor = { kind: 'operator', person: { id: 'anna', name: 'Anna', effects: ['read', 'write', 'destructive'], manage: true } };
  const boris: Actor = { kind: 'operator', person: { id: 'boris', name: 'Boris', effects: ['read', 'write'], manage: false } };
  const queued = made('Queued for Boris', 'ready');
  const working = made('Running for Boris', 'running');
  const byBoris = run(tasksUpdate, { ids: [queued, working], status: 'backlog' }, boris);
  expect(byBoris.results.map((r) => r.ok)).toEqual([true, false]);
  expect(byBoris.results[1]?.error).toBe('Your role does not allow this');
  expect(getTask(working)?.status).toBe('running');
  expect(lastMove(queued)).toMatchObject({ by: 'Boris', person: true });
  const byLead = run(tasksUpdate, { ids: [working], status: 'backlog' }, { kind: 'lead', projectId: project.id, mode: 'auto', behalf: { id: 'boris', name: 'Boris', effects: ['read', 'write'], manage: false } });
  expect(byLead.results[0]?.ok).toBe(false);
  const byAnna = run(tasksUpdate, { ids: [working], status: 'backlog' }, anna);
  expect(byAnna.results[0]?.ok).toBe(true);
  expect(lastMove(working)).toMatchObject({ by: 'Anna', from: 'running', to: 'backlog' });
  const forBoris = made('Lead parks it for Boris', 'ready');
  run(tasksUpdate, { ids: [forBoris], status: 'backlog' }, { kind: 'lead', projectId: project.id, mode: 'auto', behalf: { id: 'boris', name: 'Boris', effects: ['read', 'write'], manage: false } });
  expect(lastMove(forBoris)).toMatchObject({ by: 'lead', behalf: 'Boris' });
  expect(listEvents(forBoris).findLast((e) => e.kind === STATUS_EVENT)?.text).toContain('Boris');
});

test('a batch runs the queue once, however many tasks it moves, and still answers and writes the history of each one', () => {
  const ids = ['First', 'Second', 'Third', 'Fourth'].map((title) => made(title, 'backlog'));
  let passes = 0;
  when('queueChanged', () => { passes += 1; });
  const answer = run(tasksUpdate, { ids: [...ids, 'missing'], status: 'ready' }, operator);
  expect(passes).toBe(1);
  expect(answer.results.map((r) => r.ok)).toEqual([true, true, true, true, false]);
  for (const id of ids) expect(lastMove(id)).toMatchObject({ from: 'backlog', to: 'ready', person: true });
});
