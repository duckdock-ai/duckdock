import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, createTask, getProject, getTask, setTask } from '../src/db.js';
import { CommandError, run } from '../src/platform/command.js';
import { placeRemove, placeSave } from '../src/places/placeCommands.js';
import { placeFor, placeRefusal, runtimeNeeds } from '../src/places/places.js';
import { LOCAL_PLACE } from '../src/places/local.js';
import { projectUpdate } from '../src/projects/projectCommands.js';
import { taskUpdate } from '../src/tasks/taskCommands.js';
import { versionAtLeast } from '../src/agents/adapters/claude.js';
import type { RuntimeNeed } from '../src/agents/adapters/types.js';

const operator = { kind: 'operator' } as const;
async function refused(work: () => unknown): Promise<boolean> {
  try { await work(); } catch (e) { return e instanceof CommandError; }
  return false;
}
const NEEDS: RuntimeNeed[] = ['guard', 'isolation', 'readOnly', 'hosts', 'turnLimit'];
const project = createProject({ name: 'Places', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-places-')), base_branch: 'main', slots: 1 });
const saved = await run(placeSave, { name: 'node box', kind: 'docker', settings: { image: 'node:22' } }, operator);

test('a container holds isolation, read-only and hosts itself, so the runtime is not asked for them', () => {
  const docker = placeFor({ place_id: saved.id, placed_on: null }, null, null, { place_id: null });
  expect(runtimeNeeds(docker, NEEDS)).toEqual(['guard', 'turnLimit']);
  expect(placeRefusal(docker, NEEDS)).toBeNull();
  const here = placeFor({ place_id: null, placed_on: null }, null, null, { place_id: null });
  expect(runtimeNeeds(here, NEEDS)).toEqual(NEEDS);
});

test('a place is saved only with settings its kind accepts, and this machine cannot be saved', async () => {
  expect(saved).toMatchObject({ kind: 'docker', state: 'unknown', settings: { image: 'node:22', network: 'proxy' } });
  expect(await refused(() => run(placeSave, { name: 'no image', kind: 'docker', settings: {} }, operator))).toBe(true);
  expect(await refused(() => run(placeSave, { name: 'here again', kind: LOCAL_PLACE, settings: {} }, operator))).toBe(true);
});

test('a project and a task take only a place that exists, the task agent cannot choose one, and a started task keeps its place', async () => {
  expect(await refused(() => run(projectUpdate, { id: project.id, place_id: 'nowhere' }, operator))).toBe(true);
  await run(projectUpdate, { id: project.id, place_id: saved.id }, operator);
  expect(getProject(project.id)?.place_id).toBe(saved.id);
  const task = createTask({ project_id: project.id, title: 'On the box' });
  expect(await refused(() => run(taskUpdate, { id: task.id, place_id: saved.id }, { kind: 'agent', name: 'Worker', taskId: task.id, projectId: project.id }))).toBe(true);
  await run(taskUpdate, { id: task.id, place_id: saved.id }, operator);
  expect(getTask(task.id)?.place_id).toBe(saved.id);
  setTask(task.id, { placed_on: saved.id, status: 'running' }, false);
  expect(await refused(() => run(taskUpdate, { id: task.id, place_id: LOCAL_PLACE }, operator))).toBe(true);
  expect(await refused(() => run(placeRemove, { id: saved.id }, operator))).toBe(true);
  setTask(task.id, { status: 'done' }, false);
  await run(placeRemove, { id: saved.id }, operator);
  expect(getProject(project.id)?.place_id).toBeNull();
});

test('Claude Code on a place must be the version that takes its settings over stdin', () => {
  expect(versionAtLeast('2.1.327 (Claude Code)', '2.1.327')).toBe(true);
  expect(versionAtLeast('2.2.0 (Claude Code)', '2.1.327')).toBe(true);
  expect(versionAtLeast('2.1.99 (Claude Code)', '2.1.327')).toBe(false);
  expect(versionAtLeast('not a version', '2.1.327')).toBe(false);
});
