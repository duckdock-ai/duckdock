import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { claimTask, createProject, createTask, setTask } from '../src/db.js';

const project = createProject({ name: 'Claim', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-claim-')), base_branch: 'main', slots: 1 });

test('a queued task is claimed once; a second claim and a claim of a task not in the queue get nothing', () => {
  const task = createTask({ project_id: project.id, title: 'Once' });
  expect(claimTask(task.id, 'starting')).toBeUndefined();
  setTask(task.id, { status: 'ready' });
  expect(claimTask(task.id, 'starting')?.status).toBe('running');
  expect(claimTask(task.id, 'starting')).toBeUndefined();
});
