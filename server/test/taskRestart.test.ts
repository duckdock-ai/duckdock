import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createProject, createTask, getTask } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { taskRestartAt } from '../src/tasks/taskRestart.js';

const project = createProject({ name: 'Restart', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-restart-')), base_branch: 'main', slots: 1 });
const person = { kind: 'operator' as const };

test('a task without that step refuses with the steps it has, and an agent may not restart a task', () => {
  const task = createTask({ project_id: project.id, title: 'Plain' });
  expect(() => run(taskRestartAt, { id: task.id, step: 'Deploy' }, person)).toThrow('Deploy');
  expect(() => run(taskRestartAt, { id: task.id, step: 'Deploy' }, { kind: 'agent', name: 'Coder', projectId: project.id, taskId: task.id })).toThrow();
  expect(getTask(task.id)?.status).toBe('backlog');
});
