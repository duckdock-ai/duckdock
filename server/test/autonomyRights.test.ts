import './kit/core.js';
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createProject, forgetSetting, getSetting, getTask, peopleStore, setSetting, setTask } from '../src/db.js';
import { until } from './kit/wait.js';
import { pipelineSave } from '../src/flows/pipelineCommands.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { present } from '../src/platform/present.shared.js';
import { taskSetAutonomy } from '../src/tasks/autonomy.js';
import { autonomousBy } from '../src/shapes/autonomy.shared.js';
import { run, type Actor, type PersonRef } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';

const project = createProject({ name: 'Autonomy rights', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-autonomy-')), base_branch: 'main', slots: 1 });
const kept = getSetting('roles');
afterAll(() => { if (kept === undefined) forgetSetting('roles'); else setSetting('roles', kept); });
setSetting('roles', JSON.stringify([
  { id: 'owner', name: 'Owner', effects: ['read', 'write', 'destructive'], manage: true },
  { id: 'member', name: 'Member', effects: ['read', 'write'], manage: false },
  { id: 'reviewer', name: 'Reviewer', effects: ['read', 'write'], manage: false },
]));
const ann: PersonRef = { id: 'autonomy-ann', name: 'Ann', effects: ['read', 'write'], manage: false };
const rita: PersonRef = { id: 'autonomy-rita', name: 'Rita', effects: ['read', 'write'], manage: false };
peopleStore.savePerson({ id: ann.id, name: ann.name, role: 'member', created: 1, last_seen: 0, disabled: 0, pending: 0 });
peopleStore.savePerson({ id: rita.id, name: rita.name, role: 'reviewer', created: 2, last_seen: 0, disabled: 0, pending: 0 });
const as = (person: PersonRef): Actor => ({ kind: 'operator', person });
const autonomyOf = (id: string) => { const task = present(getTask(id), 'task'); return autonomousBy(task, getTask) ? 'autonomous' : 'supervised'; };

const reviewed = run(pipelineSave, { project_id: project.id, name: 'Reviewed alone', purpose: 'A reviewer decides.', steps: [{ name: 'Review', type: 'human', settings: { decider: 'role:reviewer' } }] }, as(rita));
const made = (title: string, more: Record<string, unknown> = {}) => run(taskCreate, { project_id: project.id, title, pipeline: reviewed.id, ...more }, as(ann));

test('only someone who may decide every person step of the route sets a task to run on its own', () => {
  const task = made('Ship the notes');
  expect(() => run(taskSetAutonomy, { id: task.id, autonomy: 'autonomous' }, as(ann))).toThrow(m().autonomyNotYours('Review', 'Ship the notes'));
  expect(autonomyOf(task.id)).toBe('supervised');
  run(taskSetAutonomy, { id: task.id, autonomy: 'autonomous' }, as(rita));
  expect(getTask(task.id)).toMatchObject({ autonomy: 'autonomous', autonomy_by: rita.id });
  run(taskSetAutonomy, { id: task.id, autonomy: 'supervised' }, as(ann));
  expect(autonomyOf(task.id)).toBe('supervised');
});

test('an epic set to run on its own carries its tasks, unless a task says otherwise', () => {
  const epic = run(taskCreate, { project_id: project.id, title: 'Release 2', kind: 'epic' }, as(ann));
  const inside = made('Write the changelog', { parent_id: epic.id });
  const own = made('Check the links', { parent_id: epic.id });
  expect(() => run(taskSetAutonomy, { id: epic.id, autonomy: 'autonomous' }, as(ann))).toThrow(m().autonomyNotYours('Review', 'Write the changelog'));
  run(taskSetAutonomy, { id: epic.id, autonomy: 'autonomous' }, as(rita));
  run(taskSetAutonomy, { id: own.id, autonomy: 'supervised' }, as(rita));
  expect(autonomyOf(inside.id)).toBe('autonomous');
  expect(autonomyOf(own.id)).toBe('supervised');
  run(taskSetAutonomy, { id: own.id, autonomy: 'inherit' }, as(rita));
  expect(autonomyOf(own.id)).toBe('autonomous');
});

test('the lead sets it with the rights of the person it acts for and leaves a card of the change', () => {
  const task = made('Tidy the footer');
  const lead = (behalf: PersonRef): Actor => ({ kind: 'lead', projectId: project.id, behalf, mode: 'auto' });
  expect(() => run(taskSetAutonomy, { id: task.id, autonomy: 'autonomous' }, lead(ann))).toThrow(m().autonomyNotYours('Review', 'Tidy the footer'));
  run(taskSetAutonomy, { id: task.id, autonomy: 'autonomous' }, lead(rita));
  expect(getTask(task.id)?.autonomy_by).toBe(rita.id);
});

const SETTLES_WITHIN_MS = 5_000;
const atReview = (title: string, more: Record<string, unknown> = {}) => {
  const task = made(title, more);
  setTask(task.id, { status: 'review', stage_id: present(reviewed.stages[0], 'stage').id }, false);
  return task;
};
const leftReview = (id: string) => until(async () => (getTask(id)?.status === 'review' ? undefined : getTask(id)), SETTLES_WITHIN_MS, 'the task to go on');

test('a task already waiting at a person step goes on at once when it is set to run on its own', async () => {
  const task = atReview('Waiting already');
  run(taskSetAutonomy, { id: task.id, autonomy: 'autonomous' }, as(rita));
  expect((await leftReview(task.id)).status).not.toBe('review');
});

test('an epic set to run on its own moves on the tasks of it that already wait, but not one that keeps its own setting', async () => {
  const epic = run(taskCreate, { project_id: project.id, title: 'Release 3', kind: 'epic' }, as(ann));
  const inside = atReview('Waiting inside', { parent_id: epic.id });
  const own = atReview('Kept supervised', { parent_id: epic.id });
  run(taskSetAutonomy, { id: own.id, autonomy: 'supervised' }, as(rita));
  run(taskSetAutonomy, { id: epic.id, autonomy: 'autonomous' }, as(rita));
  expect((await leftReview(inside.id)).status).not.toBe('review');
  expect(getTask(own.id)?.status).toBe('review');
});
