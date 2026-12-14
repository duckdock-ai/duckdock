import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimTask, createProject, createTask, releaseRun, setTask, stillHeld } from '../src/db.js';

const project = createProject({ name: 'Claim', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-claim-')), base_branch: 'main', slots: 1 });

test('a queued task is claimed once; a second claim and a claim of a task not in the queue get nothing', () => {
  const task = createTask({ project_id: project.id, title: 'Once' });
  expect(claimTask(task.id, 'starting')).toBeUndefined();
  setTask(task.id, { status: 'ready' });
  expect(claimTask(task.id, 'starting')?.status).toBe('running');
  expect(claimTask(task.id, 'starting')).toBeUndefined();
});

test('a task is not claimed while the run that held it has not ended, and a late result of that run no longer holds it', () => {
  const task = createTask({ project_id: project.id, title: 'Twice' });
  setTask(task.id, { status: 'ready', stage_id: 'work' });
  const first = claimTask(task.id, 'starting');
  const token = first?.run_token ?? '';
  expect(token).not.toBe('');
  expect(stillHeld(task.id, { token, stage_id: 'work' })).toBe(true);
  setTask(task.id, { status: 'backlog' });
  expect(stillHeld(task.id, { token, stage_id: 'work' })).toBe(false);
  setTask(task.id, { status: 'ready' });
  expect(claimTask(task.id, 'starting')).toBeUndefined();
  releaseRun(task.id, token);
  const second = claimTask(task.id, 'starting');
  expect(second?.run_token).not.toBe(token);
  expect(stillHeld(task.id, { token, stage_id: 'work' })).toBe(false);
  expect(stillHeld(task.id, { token: second?.run_token ?? '', stage_id: 'work' })).toBe(true);
});
