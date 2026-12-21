import { afterAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { conversationUpdate } from '../src/chat/chatCommands.js';
import { addChat, createConversation, createProject, createTask, saveMemory } from '../src/db.js';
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

test('the palette finds the person\'s conversations of every project by title or by what was said, with the project name', () => {
  const [pond, barn] = repos.map((repo, i) => createProject({ name: `Talk${i}`, repo_path: repo, base_branch: 'main', slots: 1 }));
  if (!pond || !barn) throw new Error('projects');
  const titled = (projectId: string, title: string, said: string | null) => {
    const made = createConversation(projectId, 'p1');
    run(conversationUpdate, { id: made.id, title }, person);
    if (said) addChat(projectId, 'user', said, { conversationId: made.id });
    return made;
  };
  const release = titled(pond.id, 'Two things about the release', 'Notes and the version');
  const deploy = titled(barn.id, 'Deploy checklist', 'Two things are missing: the migration and the rollback');
  titled(barn.id, 'Two things never said', null);
  const elsewhere = createConversation(barn.id, 'p2');
  addChat(barn.id, 'user', 'Two things of another person', { conversationId: elsewhere.id });
  const found = run(workspaceFind, { query: 'two things' }, person).conversations;
  expect(found.map((one) => [one.id, one.project_name])).toEqual([[release.id, 'Talk0'], [deploy.id, 'Talk1']]);
  expect(run(workspaceFind, { query: 'rollback' }, person).conversations.map((one) => one.id)).toEqual([deploy.id]);
  expect(run(workspaceFind, { query: 'two things' }, { kind: 'agent', name: 'coder', projectId: barn.id, taskId: null }).conversations).toEqual([]);
});
