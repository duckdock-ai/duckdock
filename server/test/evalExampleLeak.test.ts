import { expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildFixture } from '../../evals/src/lib/fixture.js';
import { createProject, createTask, saveMemory } from '../src/db.js';
import { caseArchive } from '../src/evals/caseArchive.js';
import { git, repository } from './instance.js';

const PERSON = { author: 'Ada', origin: 'person' as const };
const PAUSE_MS = 5;

test('an example replays from its start commit with no later commit, branch or knowledge written after the start', async () => {
  const repo = repository({ 'greet.ts': 'Helo\n' });
  const start = git(repo, 'rev-parse', 'HEAD');
  const project = createProject({ name: 'leak', repo_path: repo, base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Fix the greeting' });
  const known = saveMemory({ ...PERSON, project_id: project.id, kind: 'decision', title: 'Greeting', body: 'Say hello politely.' });
  await Bun.sleep(PAUSE_MS);
  const startedAt = Date.now();
  await Bun.sleep(PAUSE_MS);
  saveMemory({ ...PERSON, id: known.id, project_id: project.id, kind: 'decision', title: 'Greeting', body: 'The fix: write Hello in greet.ts.' });
  saveMemory({ ...PERSON, project_id: project.id, kind: 'gotcha', title: 'Later lesson', body: 'Helo was a typo.' });
  saveMemory({ ...PERSON, project_id: project.id, kind: 'note', title: 'Written by the task', body: 'Fixed.', task_id: task.id });
  git(repo, 'checkout', '-q', '-b', 'duckdock/fix');
  writeFileSync(join(repo, 'greet.ts'), 'Hello\n');
  git(repo, 'add', '-A');
  git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Fix the greeting');
  git(repo, 'checkout', '-q', 'main');
  git(repo, 'merge', '-q', '--ff-only', 'duckdock/fix');

  const archive = await caseArchive({ project_id: project.id, pipeline_id: null, started_at: startedAt, task_id: task.id });
  expect(archive.memory.map((page) => [page.title, page.body])).toEqual([['Greeting', 'Say hello politely.']]);
  expect(archive.memory_versions.every((version) => Number(version.ts) <= startedAt)).toBe(true);
  expect(archive.tasks).toEqual([]);

  const cell = join(mkdtempSync(join(tmpdir(), 'example-cell-')), 'repo');
  await buildFixture(cell, [], { repo, commit: start });
  expect(git(cell, 'log', '--oneline').split('\n')).toHaveLength(1);
  expect(git(cell, 'branch', '--list')).toBe('* main');
  expect(readFileSync(join(cell, 'greet.ts'), 'utf8')).toBe('Helo\n');
});
