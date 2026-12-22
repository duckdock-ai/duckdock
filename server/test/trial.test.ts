import './kit/core.js';
import { afterAll, expect, test } from 'bun:test';
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, createTask, getPipeline, getTask, type Stage } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { DUCKDOCK_HOME } from '../src/platform/home.js';
import { pipelinePin, pipelineTrial, pipelineTrials, pipelineUnpin } from '../src/flows/trialCommands.js';
import { END, PASS, START } from '../src/shapes/pipeline.shared.js';
import { outdatedSteps } from '../src/shapes/trial.shared.js';

const repo = mkdtempSync(join(tmpdir(), 'duckdock-trial-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
writeFileSync(join(repo, 'README.md'), '# trial\n');
execSync('git init -q -b main && git add . && git -c user.email=t@t -c user.name=t commit -qm init', { cwd: repo });
const project = createProject({ name: 'Trial', repo_path: repo, base_branch: 'main', slots: 1 });
const operator: Actor = { kind: 'operator' };
const checks = JSON.stringify([{ left: '{{task.title}}', operator: 'contains', right: 'Login' }]);
const stages: Stage[] = [
  { id: 'c', name: 'Is login', kind: 'condition', agent_id: '', settings: { checks } },
  { id: 'x', name: 'List files', kind: 'command', agent_id: '', settings: { command: 'ls' } },
  { id: 'h', name: 'Approve', kind: 'human', agent_id: '' },
];
const edges = [{ from: START, to: 'c', on: PASS }, { from: 'c', to: 'x', on: PASS }, { from: 'c', to: END, on: 'no' }, { from: 'x', to: 'h', on: PASS }, { from: 'x', to: END, on: 'fail' }, { from: 'h', to: END, on: PASS }, { from: 'h', to: 'x', on: 'changes' }];

test('a trial runs conditions and commands for real in a throwaway copy and stops at a person step until it is pinned', async () => {
  const flow = createPipeline({ name: 'Tried', stages, edges });
  const task = createTask({ project_id: project.id, title: 'Login page' });
  const first = await run(pipelineTrial, { id: flow.id, task_id: task.id }, operator);
  expect(first.steps.map((s) => [s.name, s.source, s.outcome])).toEqual([['Is login', 'ran', PASS], ['List files', 'ran', PASS], ['Approve', 'unpinned', null]]);
  expect(first.ended_by).toBe('unpinned');
  expect(JSON.stringify(first.steps[1]?.output)).toContain('README.md');
  expect(readdirSync(join(DUCKDOCK_HOME, 'trials', project.id))).toEqual([]);
  expect(getTask(task.id)).toMatchObject({ status: task.status, run_id: null, worktree: null, activity: '' });

  run(pipelinePin, { id: flow.id, step: 'Approve', outcome: PASS, note: 'Looks right' }, operator);
  const second = await run(pipelineTrial, { id: flow.id, task_id: task.id }, operator);
  expect(second.ended_by).toBe('done');
  expect(second.steps.at(-1)).toMatchObject({ name: 'Approve', source: 'pinned', outcome: PASS, from: 'x', on: PASS });
  expect(run(pipelineTrials, { id: flow.id }, operator).map((t) => t.id)).toEqual([second.id, first.id]);

  run(pipelinePin, { id: flow.id, step: 'List files', from: second.id }, operator);
  expect(getPipeline(flow.id)?.pins?.x?.outcome).toBe(PASS);
  run(pipelineUnpin, { id: flow.id, step: 'x' }, operator);
  expect(getPipeline(flow.id)?.pins?.x).toBeUndefined();
  expect(() => run(pipelinePin, { id: flow.id, step: 'Approve', outcome: 'maybe' }, operator)).toThrow();
  expect(existsSync(task.worktree ?? join(repo, 'never'))).toBe(false);
});

test('a step is outdated when its settings, its incoming lines or an earlier pin changed after it ran', () => {
  const ran = { stages, edges };
  const steps = [{ step: 'c', started: 100, pinned: false }, { step: 'x', started: 200, pinned: false }, { step: 'h', started: 300, pinned: true }];
  const pins = { h: { outcome: PASS, note: '', output: null, at: 50, from: null } };
  expect(outdatedSteps(ran, ran, steps, pins)).toEqual({});
  const edited = { stages: stages.map((s) => (s.id === 'x' ? { ...s, settings: { command: 'ls -la' } } : s)), edges };
  expect(outdatedSteps(ran, edited, steps, pins)).toEqual({ x: 'settings' });
  const later = { stages: stages.map((s) => (s.id === 'h' ? { ...s, agent_id: 'someone' } : s)), edges };
  expect(outdatedSteps(ran, later, steps, pins)).toEqual({ h: 'settings', x: 'loop' });
  const relinked = { stages, edges: edges.filter((e) => !(e.from === 'h' && e.on === 'changes')) };
  expect(outdatedSteps(ran, relinked, steps, pins)).toEqual({ x: 'inputs' });
  expect(outdatedSteps(ran, ran, steps, { ...pins, c: { outcome: PASS, note: '', output: null, at: 400, from: null } })).toEqual({ c: 'pin', x: 'pin', h: 'pin' });
  expect(outdatedSteps(ran, ran, steps, {})).toEqual({ h: 'pin', x: 'loop' });
});
