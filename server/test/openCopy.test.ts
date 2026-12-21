import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, createTask } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { taskOpenCopy } from '../src/tasks/openCopy.js';

const project = createProject({ name: 'Copies', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-copy-')), base_branch: 'main', slots: 1 });
const task = createTask({ project_id: project.id, title: 'No copy yet' });

test('a task without a working copy says so instead of opening anything', async () => {
  await expect(Promise.resolve().then(() => run(taskOpenCopy, { id: task.id }, { kind: 'operator' }))).rejects.toThrow(process.platform === 'darwin' || process.platform === 'linux' || process.platform === 'win32' ? m().noWorkingCopy : m().noFolderOpener);
});

test('only a person opens a folder, never the lead agent', async () => {
  await expect(Promise.resolve().then(() => run(taskOpenCopy, { id: task.id }, { kind: 'lead', projectId: project.id }))).rejects.toThrow();
});
