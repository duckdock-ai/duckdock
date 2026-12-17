import { expect, test } from 'bun:test';
import { createProject, endRunRow, getTask, newId, RUN_KIND, startRunRow } from '../src/db.js';
import { taskCreate, taskUpdate } from '../src/tasks/taskCommands.js';
import { stateOf } from '../src/notify/projectState.js';
import { openEpicsLine } from '../src/chat/openEpics.js';
import { goalSpent } from '../src/chat/goalLine.js';
import { weightedOfDollars } from '../src/agents/prices.js';
import { run } from '../src/platform/command.js';

const operator = { kind: 'operator' } as const;
const server = createProject({ name: 'Server', repo_path: '/nowhere/server', base_branch: 'main', slots: 1 });
const web = createProject({ name: 'Web', repo_path: '/nowhere/web', base_branch: 'main', slots: 1 });
const epic = run(taskCreate, { project_id: server.id, title: 'Timezones', kind: 'epic' }, operator);
const api = run(taskCreate, { project_id: server.id, title: 'Store the timezone', parent_id: epic.id }, operator);
const form = run(taskCreate, { project_id: web.id, title: 'Timezone in the form', parent_id: epic.id, needs: [api.id] }, operator);
const loose = run(taskCreate, { project_id: web.id, title: 'Next runs list' }, operator);

test('an epic holds tasks of another project, created there or moved in', () => {
  run(taskUpdate, { id: loose.id, parent_id: epic.id }, operator);
  expect([getTask(form.id)?.parent_id, getTask(loose.id)?.parent_id]).toEqual([epic.id, epic.id]);
});

test('the state of the epic\'s project shows it whole, and the other project lists its parts under elsewhere', () => {
  const home = stateOf(server.id, ['work']).epics?.find((one) => one.id === epic.id);
  expect(home?.total).toBe(3);
  expect(home?.tasks.find((one) => one.id === form.id)?.project).toBe('Web');
  const other = stateOf(web.id, ['work']);
  expect(other.epics?.map((one) => one.id)).toEqual([]);
  expect(other.elsewhere?.map((one) => ({ id: one.id, project: one.project, tasks: one.tasks.length }))).toEqual([{ id: epic.id, project: 'Server', tasks: 2 }]);
});

test('the open epics line of either project names the epic with its projects', () => {
  expect(openEpicsLine(web.id)).toContain('"Timezones"');
  expect(openEpicsLine(server.id)).toContain('in Server, Web');
});

test('a goal over the epic counts what its tasks spend in every project', () => {
  const started = Date.now() - 1;
  const runId = newId();
  startRunRow({ id: runId, kind: RUN_KIND.work, projectId: web.id, taskId: form.id, agent: 'Coder', runtime: 'duckdock', model: 'claude-opus-5-5', connectionId: null });
  endRunRow(runId, 'ok', { tokens_in: 0, tokens_out: 0, weighted: weightedOfDollars(2) }, 'claude-opus-5-5');
  expect(goalSpent({ project_id: server.id, epic_id: epic.id, started })).toBeCloseTo(2);
  expect(goalSpent({ project_id: server.id, epic_id: null, started })).toBe(0);
});
