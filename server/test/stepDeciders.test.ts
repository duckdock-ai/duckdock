import './kit/core.js';
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createProject, forgetSetting, getSetting, getTask, peopleStore, setSetting, setTask } from '../src/db.js';
import { pipelineSave } from '../src/flows/pipelineCommands.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { taskApprove, taskReject } from '../src/tasks/reviewCommands.js';
import { waitingOf } from '../src/people/waiting.js';
import { CommandError, run, type Actor, type PersonRef } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { present } from '../src/platform/present.shared.js';

const project = createProject({ name: 'Deciders', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-deciders-')), base_branch: 'main', slots: 1 });
const kept = (['roles', 'access'] as const).map((key) => [key, getSetting(key)] as const);
afterAll(() => { for (const [key, value] of kept) { if (value === undefined) forgetSetting(key); else setSetting(key, value); } });
setSetting('roles', JSON.stringify([
  { id: 'owner', name: 'Owner', effects: ['read', 'write', 'destructive'], manage: true },
  { id: 'member', name: 'Member', effects: ['read', 'write'], manage: false },
  { id: 'reviewer', name: 'Reviewer', effects: ['read', 'write'], manage: false },
]));
setSetting('access', 'shared');
const ann: PersonRef = { id: 'person-ann', name: 'Ann', effects: ['read', 'write'], manage: false };
const rita: PersonRef = { id: 'person-rita', name: 'Rita', effects: ['read', 'write'], manage: false };
peopleStore.savePerson({ id: ann.id, name: ann.name, role: 'member', created: 1, last_seen: 0, disabled: 0, pending: 0 });
peopleStore.savePerson({ id: rita.id, name: rita.name, role: 'reviewer', created: 2, last_seen: 0, disabled: 0, pending: 0 });
const as = (person: PersonRef): Actor => ({ kind: 'operator', person });

const pipeline = run(pipelineSave, {
  project_id: project.id, name: 'Reviewed', purpose: 'A reviewer decides.',
  steps: [{ name: 'Review', type: 'human', settings: { decider: 'role:reviewer' } }],
}, as(rita));
const review = present(pipeline.stages.find((stage) => stage.name === 'Review'), 'review step');

function waitingAtReview(title: string): string {
  const task = run(taskCreate, { project_id: project.id, title, pipeline: pipeline.id }, as(ann));
  setTask(task.id, { status: 'review', stage_id: review.id }, false);
  return task.id;
}

test('a person step that names a role is decided only by the people of that role', async () => {
  const id = waitingAtReview('Check the copy');
  await expect(Promise.resolve().then(() => run(taskApprove, { id }, as(ann)))).rejects.toThrow(m().decisionNotYours('Review'));
  await expect(Promise.resolve().then(() => run(taskReject, { id, comment: 'No' }, as(ann)))).rejects.toThrow(CommandError);
  expect(getTask(id)?.status).toBe('review');
  await run(taskApprove, { id }, as(rita));
  expect(getTask(id)?.status).not.toBe('review');
});

test('the task waits in For me of the people who decide, not of everyone', () => {
  const id = waitingAtReview('Check the title');
  const people = waitingOf(present(getTask(id), 'task'))?.people ?? [];
  expect(people).toContain(rita.id);
  expect(people).not.toContain(ann.id);
});

test('a person step that names one person is decided by that person', async () => {
  const solo = run(pipelineSave, { project_id: project.id, name: 'Ann decides', purpose: 'Only Ann.', steps: [{ name: 'Sign off', type: 'human', settings: { decider: `person:${ann.id}` } }] }, as(rita));
  const stage = present(solo.stages[0], 'sign off');
  const task = run(taskCreate, { project_id: project.id, title: 'Sign the notes', pipeline: solo.id }, as(ann));
  setTask(task.id, { status: 'review', stage_id: stage.id }, false);
  await expect(Promise.resolve().then(() => run(taskApprove, { id: task.id }, as(rita)))).rejects.toThrow(m().decisionNotYours('Sign off'));
  expect(waitingOf(present(getTask(task.id), 'task'))?.people).toEqual([ann.id]);
});
