import { expect, test } from 'bun:test';
import { createConversation, currentConversation, getChatMessage, createProject, getConversation, getTask, listEvents, setTask, type Status } from '../src/db.js';
import { chatBusy, chatQueue } from '../src/chat/chat.js';
import { CommandError, run, type Actor } from '../src/platform/command.js';
import { taskCreate, taskUpdate } from '../src/tasks/taskCommands.js';
import { taskDiscuss } from '../src/tasks/taskDiscuss.js';
import { takeDecided } from '../src/people/attention.js';
import { STATUS_EVENT, readMove } from '../src/shapes/taskMoves.shared.js';

const project = createProject({ name: 'Talk', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const other = createProject({ name: 'Elsewhere', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const anna: Actor = { kind: 'operator', person: { id: 'anna', name: 'Anna', effects: ['read', 'write', 'destructive'], manage: true } };
const boris: Actor = { kind: 'operator', person: { id: 'boris', name: 'Boris', effects: ['read', 'write'], manage: false } };
const made = (title: string, status: Status, projectId = project.id) => {
  const task = run(taskCreate, { project_id: projectId, title }, anna);
  setTask(task.id, { status, session_id: `session-${title}` }, false);
  return task.id;
};
const lastMove = (id: string) => readMove(listEvents(id).findLast((e) => e.kind === STATUS_EVENT)?.detail);

test('stop and discuss halts the run but keeps its session, opens a thread that says why, and Continue picks it up again', () => {
  const working = made('Rework the fee model', 'running');
  takeDecided(project.id);
  const answer = run(taskDiscuss, { ids: [working] }, anna);
  expect(answer.results).toEqual([{ id: working, ok: true }]);
  expect(getTask(working)?.status).toBe('blocked');
  expect(getTask(working)?.session_id).toBe('session-Rework the fee model');
  expect(getConversation(answer.conversation_id)?.task_id).toBe(working);
  expect(lastMove(working)).toMatchObject({ from: 'running', to: 'blocked', by: 'Anna', person: true });
  expect(lastMove(working)?.why).toBeTruthy();
  const first = getChatMessage(answer.line_id);
  expect(first?.role).toBe('system');
  expect(first?.conversation_id).toBe(answer.conversation_id);
  expect(first?.text).toContain('Rework the fee model');
  expect(takeDecided(project.id).join('\n')).toContain('Rework the fee model');
  run(taskUpdate, { id: working, status: 'ready' }, anna);
  expect(['ready', 'running']).toContain(getTask(working)?.status ?? '');
  expect(getTask(working)?.session_id).toBe('session-Rework the fee model');
});

test('one task is talked over in the person\'s own thread of that task, not in the conversation it was created from', () => {
  const origin = createConversation(project.id, 'anna');
  const working = made('Tune the alerts', 'running');
  setTask(working, { conversation_id: origin.id }, false);
  const thread = run(taskDiscuss, { ids: [working] }, anna).conversation_id;
  expect(thread).not.toBe(origin.id);
  expect(getConversation(thread)).toMatchObject({ project_id: project.id, person_id: 'anna', task_id: working, title: 'Tune the alerts' });
  setTask(working, { status: 'running' }, false);
  expect(run(taskDiscuss, { ids: [working] }, anna).conversation_id).toBe(thread);
});

test('a selection is talked over in one thread; a queued task goes back to the backlog, and a running one Boris may not stop is named with the reason', () => {
  const queued = made('Queued for talk', 'ready');
  const working = made('Running for talk', 'running');
  const answer = run(taskDiscuss, { ids: [queued, working] }, boris);
  expect(answer.results.map((r) => r.ok)).toEqual([true, false]);
  expect(answer.results[1]?.error).toBe('Your role does not allow this');
  expect(getTask(queued)?.status).toBe('backlog');
  expect(getTask(working)?.status).toBe('running');
  expect(getChatMessage(answer.line_id)?.text).toContain('Queued for talk');
});

test('tasks of two projects are not talked over in one thread, and an empty list is refused', () => {
  expect(() => run(taskDiscuss, { ids: [made('Here', 'running'), made('There', 'running', other.id)] }, anna)).toThrow(CommandError);
  expect(() => run(taskDiscuss, { ids: [] }, anna)).toThrow(CommandError);
});

test('the thread belongs to the person who pressed stop and discuss, and someone else\'s private thread is not reused', () => {
  const working = made('Pick the fee rounding', 'running');
  const annas = run(taskDiscuss, { ids: [working] }, anna);
  expect(getConversation(annas.conversation_id)?.person_id).toBe('anna');
  const borisThread = run(taskDiscuss, { ids: [working] }, boris);
  expect(borisThread.conversation_id).not.toBe(annas.conversation_id);
  expect(getConversation(borisThread.conversation_id)?.person_id).toBe('boris');
  expect(getConversation(borisThread.conversation_id)?.task_id).toBe(working);
  expect(run(taskDiscuss, { ids: [working] }, anna).conversation_id).toBe(annas.conversation_id);
});

test('a discussion thread is a lead conversation of its own, with its own turn and queue', () => {
  const current = currentConversation(project.id, 'anna').id;
  const working = made('Check the retry budget', 'ready');
  const thread = run(taskDiscuss, { ids: [working] }, anna).conversation_id;
  expect(thread).not.toBe(current);
  expect(chatBusy(thread)).toBe(false);
  expect(chatQueue(thread)).toEqual([]);
});
