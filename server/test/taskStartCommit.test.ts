import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProject, createTask, getProject, getTask, setTask } from '../src/db.js';
import { workplace } from '../src/flows/agentStart.js';
import { localPlace, LOCAL_PLACE } from '../src/places/local.js';
import { present } from '../src/platform/present.shared.js';
import { git, repository } from './instance.js';

test('a task keeps the commit of the base branch it started from, also after the base moves on', async () => {
  const repo = repository({ 'a.txt': 'one\n' });
  const started = git(repo, 'rev-parse', 'HEAD');
  const project = present(getProject(createProject({ name: 'start', repo_path: repo, base_branch: git(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), slots: 1 }).id), 'project');
  const task = createTask({ project_id: project.id, title: 'Change a' });
  const opened = await localPlace.open({ id: LOCAL_PLACE, name: LOCAL_PLACE, kind: LOCAL_PLACE, settings: '{}' });
  setTask(task.id, await workplace(project, task, opened), false);
  expect(getTask(task.id)?.start_commit).toBe(started);
  writeFileSync(join(repo, 'b.txt'), 'two\n');
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'later');
  await workplace(project, present(getTask(task.id), 'task'), opened);
  expect(getTask(task.id)?.start_commit).toBe(started);
});
