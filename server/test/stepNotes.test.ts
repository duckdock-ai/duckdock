import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createAgent, createProject, createTask } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { taskNote } from '../src/tasks/taskNotes.js';
import { takeNotes } from '../src/flows/stepNotes.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-notes-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const project = createProject({ name: 'Notes', repo_path: copy, base_branch: 'main', slots: 1 });
const tester = createAgent({ name: 'Tester' });

test('a note reaches the named agent once, an unknown name is refused, and an agent writes only on its own task', () => {
  const task = createTask({ project_id: project.id, title: 'Login', agent_id: tester.id });
  const other = createTask({ project_id: project.id, title: 'Other', agent_id: tester.id });
  const worker = { kind: 'agent' as const, name: 'Coder', projectId: project.id, taskId: task.id };
  expect(run(taskNote, { task_id: task.id, to: 'tester', text: 'Use the seeded admin account.' }, worker)).toEqual({ to: 'Tester' });
  expect(() => run(taskNote, { task_id: task.id, to: 'Deployer', text: 'x' }, worker)).toThrow('Tester');
  expect(() => run(taskNote, { task_id: other.id, to: 'Tester', text: 'x' }, worker)).toThrow();
  expect(takeNotes(task.id, ['Someone else'])).toBe('');
  expect(takeNotes(task.id, ['Tester'])).toContain('Use the seeded admin account.');
  expect(takeNotes(task.id, ['Tester'])).toBe('');
});
