import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, getTask, setTask } from '../src/db.js';
import { END, PASS, START } from '../src/shapes/pipeline.shared.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { shown } from '../src/tasks/taskView.js';
import { run, type Actor } from '../src/platform/command.js';
import { projectStarters } from '../src/projects/projectCommands.js';
import { recentRepos } from '../src/projects/sources.js';

const operator: Actor = { kind: 'operator' };
const place = mkdtempSync(join(tmpdir(), 'duckdock-first-run-'));
afterAll(() => rmSync(place, { recursive: true, force: true }));

function repository(path: string, changedAt: number, files: Record<string, string> = {}) {
  mkdirSync(path, { recursive: true });
  Bun.spawnSync(['git', 'init', '-q', path]);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(path, name), text);
  const stamp = new Date(changedAt);
  for (const mark of ['.git', '.git/HEAD']) utimesSync(join(path, mark), stamp, stamp);
  return path;
}

test('the recent repositories are the git folders at home and in the usual code places, the last changed first', () => {
  const home = join(place, 'home');
  repository(join(home, 'code', 'older'), Date.UTC(2026, 0, 1));
  repository(join(home, 'code', 'newer'), Date.UTC(2026, 5, 1));
  repository(join(home, 'loose'), Date.UTC(2026, 2, 1));
  mkdirSync(join(home, 'code', 'not-a-repo'), { recursive: true });
  expect(recentRepos(home).map((repo) => repo.shown)).toEqual(['~/code/newer', '~/loose', '~/code/older']);
});

test('the first asks come from the repository: rules to write, checks to run, the code to explain, CI or a README to add, or a plan for an empty one', async () => {
  const filled = repository(join(place, 'filled'), Date.now(), { 'package.json': JSON.stringify({ scripts: { test: 'bun test' } }), 'README.md': '# Pond' });
  const ruled = repository(join(place, 'ruled'), Date.now(), { 'AGENTS.md': '# Rules', 'main.go': 'package main' });
  const empty = repository(join(place, 'empty'), Date.now());
  const starters = async (repo: string) => (await run(projectStarters, { id: createProject({ name: repo, repo_path: repo, base_branch: 'main', slots: 1 }).id }, operator)).starters;
  expect(await starters(filled)).toEqual([{ kind: 'agents', detail: '' }, { kind: 'tests', detail: 'npm run test' }, { kind: 'explain', detail: '' }, { kind: 'ci', detail: 'npm run test' }]);
  expect(await starters(ruled)).toEqual([{ kind: 'explain', detail: '' }, { kind: 'readme', detail: '' }]);
  expect(await starters(empty)).toEqual([{ kind: 'plan', detail: '' }]);
});

test('a task stopped at its pull request step asks for the code host there, and a task at a person step does not', () => {
  const project = createProject({ name: 'Hosted', repo_path: repository(join(place, 'hosted'), Date.now()), base_branch: 'main', slots: 0 });
  const flow = createPipeline({ name: 'Ship', stages: [{ id: 'pr', name: 'Open the pull request', kind: 'pull', agent_id: '', settings: {} }, { id: 'person', name: 'Person decides', kind: 'human', agent_id: '', settings: {} }], edges: [{ from: START, to: 'pr', on: PASS }, { from: 'pr', to: 'person', on: PASS }, { from: 'person', to: END, on: PASS }] });
  const atStep = (stage: string) => {
    const task = run(taskCreate, { project_id: project.id, title: `At ${stage}`, pipeline: flow.id }, operator);
    setTask(task.id, { status: 'review', stage_id: stage });
    return shown(getTask(task.id) ?? task).hosting;
  };
  expect(atStep('pr')).toBe(true);
  expect(atStep('person')).toBe(false);
});
