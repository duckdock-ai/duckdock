import { afterAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { createProject, createTask, saveMemory } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { workspaceFind } from '../src/projects/findCommands.js';
import { repository } from './instance.js';

const TASKS_IN_A_BIG_WORKSPACE = 3000;
const FAST_ENOUGH_MS = 200;
const ID_PREFIX = 6;
const person: Actor = { kind: 'operator', person: { id: 'p1', name: 'Ann', effects: ['read', 'write', 'destructive'], manage: true } };
const repos = [repository({ 'README.md': 'a\n' }), repository({ 'README.md': 'b\n' })];
afterAll(() => { for (const repo of repos) rmSync(repo, { recursive: true, force: true }); });

test('the palette finds tasks of every project by words or id, and pages, quickly in a big workspace', () => {
  const [pond, barn] = repos.map((repo, i) => createProject({ name: `P${i}`, repo_path: repo, base_branch: 'main', slots: 1 }));
  if (!pond || !barn) throw new Error('projects');
  for (let i = 0; i < TASKS_IN_A_BIG_WORKSPACE; i++) createTask({ project_id: i % 2 ? pond.id : barn.id, title: `Routine chore ${i}` });
  const feed = createTask({ project_id: barn.id, title: 'Feed the ducks at dawn' });
  saveMemory({ project_id: pond.id, kind: 'decision', title: 'Ducks eat twice a day', body: 'x', author: 'Ann', origin: 'person' });
  const started = performance.now();
  const found = run(workspaceFind, { query: 'ducks' }, person);
  expect(performance.now() - started).toBeLessThan(FAST_ENOUGH_MS);
  expect(found.tasks.map((one) => one.title)).toEqual(['Feed the ducks at dawn']);
  expect(found.pages.map((one) => one.title)).toEqual(['Ducks eat twice a day']);
  expect(run(workspaceFind, { query: feed.id.slice(0, ID_PREFIX) }, person).tasks[0]?.id).toBe(feed.id);
  expect(run(workspaceFind, { query: 'dawn feed' }, person).tasks[0]?.project_id).toBe(barn.id);
  expect(run(workspaceFind, { query: '100%' }, person).tasks).toEqual([]);
});
