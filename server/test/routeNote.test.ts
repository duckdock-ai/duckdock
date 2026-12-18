import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, listEvents } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { taskCreate } from '../src/tasks/taskCommands.js';

const project = createProject({ name: 'Routes', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-routes-')), base_branch: 'main', slots: 0 });

test('a task with no agent or pipeline named says whether it changes files without an empty route name', () => {
  const task = run(taskCreate, { project_id: project.id, title: 'Plain change', changes_files: true }, { kind: 'operator' });
  const said = listEvents(task.id).map((event) => event.text);
  expect(said).toContain('The task changes files.');
  expect(said.join('\n')).not.toContain('Route ""');
});
