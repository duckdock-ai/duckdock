import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changeList, changeRedo, changeUndo, trashEmpty, trashList } from '../src/admin/changeCommands.js';
import { createProject, createTask, getTask, listEvents, setTask, summaryOf, type RowChange } from '../src/db.js';
import { m } from '../src/platform/i18n.js';
import { run, type Actor } from '../src/platform/command.js';
import { taskDelete, taskUpdate } from '../src/tasks/taskCommands.js';
import '../src/flows/recovery.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-undo-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const operator: Actor = { kind: 'operator' };
const anna: Actor = { kind: 'operator', person: { id: 'anna', name: 'Anna', effects: ['read', 'write', 'destructive'], manage: true } };
const project = createProject({ name: 'Undo', repo_path: copy, base_branch: 'main', slots: 1 });
const criteria = (id: string) => getTask(id)?.criteria ?? '';
const withCriteria = (title: string) => {
  const task = createTask({ project_id: project.id, title });
  run(taskUpdate, { id: task.id, criteria: ['tests pass', 'docs updated'] }, operator);
  return task;
};

test('undo brings back a deleted acceptance criterion and redo removes it again', () => {
  const task = withCriteria('Criteria');
  run(taskUpdate, { id: task.id, criteria: ['tests pass'] }, operator);
  const undone = run(changeUndo, {}, operator);
  expect(undone.summary).toContain('criteria');
  expect(JSON.parse(criteria(task.id))).toHaveLength(2);
  run(changeRedo, {}, operator);
  expect(JSON.parse(criteria(task.id))).toHaveLength(1);
});

test('undo is refused and names who changed the same field since', () => {
  const task = withCriteria('Blocked');
  run(taskUpdate, { id: task.id, criteria: ['tests pass'] }, operator);
  run(taskUpdate, { id: task.id, criteria: ['tests pass', 'reviewed'] }, anna);
  expect(() => run(changeUndo, {}, operator)).toThrow(/criteria of "Blocked" was changed since by Anna/);
  expect(JSON.parse(criteria(task.id))).toHaveLength(2);
});

test('a change made outside commands blocks the undo with its value now', () => {
  const task = withCriteria('Outside');
  run(taskUpdate, { id: task.id, title: 'Outside, renamed' }, operator);
  setTask(task.id, { title: 'Renamed by the engine' });
  expect(() => run(changeUndo, {}, operator)).toThrow(/title of "Outside, renamed" was changed since by DuckDock or an agent and is now "Renamed by the engine"/);
});

test('a deleted task goes to the trash and comes back from it with its fields', async () => {
  const task = withCriteria('Trashed');
  await run(taskDelete, { id: task.id }, operator);
  expect(getTask(task.id)).toBeUndefined();
  const item = run(trashList, {}, operator).find((one) => one.label === 'Trashed');
  if (!item) throw new Error('the deleted task is not in the trash');
  run(changeUndo, { id: item.id }, operator);
  expect(JSON.parse(criteria(task.id))).toHaveLength(2);
  expect(run(trashList, {}, operator).some((one) => one.id === item.id)).toBe(false);
});

test('emptying the trash forgets the deletion for good', async () => {
  const task = withCriteria('Forgotten');
  await run(taskDelete, { id: task.id }, operator);
  const item = run(trashList, {}, operator).find((one) => one.label === 'Forgotten');
  if (!item) throw new Error('the deleted task is not in the trash');
  run(trashEmpty, { ids: [item.id] }, operator);
  expect(() => run(changeUndo, { id: item.id }, operator)).toThrow(/no such change/);
});

test('the lead undoes its own change, and another person\'s only with the right to make it', () => {
  const lead: Actor = { kind: 'lead', projectId: project.id, confirmed: () => true };
  const task = withCriteria('Lead');
  run(taskUpdate, { id: task.id, title: 'Lead, renamed' }, lead);
  run(changeUndo, {}, lead);
  expect(getTask(task.id)?.title).toBe('Lead');
  run(taskUpdate, { id: task.id, title: 'Anna named it' }, anna);
  const reader: Actor = { kind: 'lead', projectId: project.id, behalf: { id: 'bob', name: 'Bob', effects: ['read'], manage: false }, confirmed: () => true };
  const annas = run(changeList, {}, operator).find((one) => one.by_name === 'Anna' && !one.undone);
  if (!annas) throw new Error('Anna\'s change is not listed');
  expect(() => run(changeUndo, { id: annas.id }, reader)).toThrow();
  run(changeUndo, { id: annas.id }, lead);
  expect(getTask(task.id)?.title).toBe('Lead');
});

test('a task deleted while it ran comes back from the trash into the queue, not running with no agent', async () => {
  const task = withCriteria('Was running');
  setTask(task.id, { status: 'running' });
  await run(taskDelete, { id: task.id }, operator);
  const item = run(trashList, {}, operator).find((one) => one.label === 'Was running');
  if (!item) throw new Error('the deleted task is not in the trash');
  run(changeUndo, { id: item.id }, operator);
  expect(listEvents(task.id).map((e) => e.text)).toContain(m().resumedAfterRestore);
});

test('a change says in plain words what changed, and names the kind of thing when no field is known', () => {
  const row = (table: string, after: Record<string, string>): RowChange => ({ table, key: { id: 'p1' }, label: 'Shop', before: Object.fromEntries(Object.keys(after).map((field) => [field, ''])), after });
  expect(summaryOf([row('projects', { knowledge_globs: '["docs/**"]' })])).toBe('Changed documents to search of "Shop"');
  expect(summaryOf([row('tasks', { criteria: '[]', named_status: 'Review', status: 'review' })])).toBe('Changed acceptance criteria, status of "Shop"');
  expect(summaryOf([row('projects', { sandbox_profile: 'strict' })])).toBe('Changed project "Shop"');
  expect(summaryOf([row('plugin_state', { blob: '1' })])).toBe('Changed item "Shop"');
  expect(summaryOf([{ table: 'settings', key: { key: 'setup_later' }, label: 'setup_later', before: null, after: { key: 'setup_later', value: 'on' } }])).toBe('Changed whether the introduction shows');
  expect(summaryOf([{ table: 'settings', key: { key: 'quiet_hours' }, label: 'quiet_hours', before: { value: '' }, after: { value: '22-8' } }])).toBe('Changed a setting');
});
