import './kit/core.js';
import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { callStep, eachStep } from '../src/flows/callStep.js';
import { calledBy } from '../src/flows/callStep.js';
import { joinStep } from '../src/flows/joinStep.js';
import { publishFlow } from '../src/flows/flow.js';
import { MAX_CALL_DEPTH, MAX_TASKS_FROM_ONE } from '../src/flows/childTasks.js';
import { pipelinePublish, pipelineSave } from '../src/flows/pipelineCommands.js';
import { run } from '../src/platform/command.js';
import { RESULT } from '../src/shapes/stepResult.shared.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { PASS } from '../src/shapes/pipeline.shared.js';
import { createProject, createTask, setTask, updatePipeline, END, START, type Stage, type Task } from '../src/db.js';

const project = createProject({ name: 'Calls', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-calls-')), base_branch: 'main', slots: 1 });
const operator = { kind: 'operator' } as const;
const leaf = run(pipelineSave, { name: 'Leaf', steps: [{ name: 'Look', type: STEP.human }] }, operator);

function chain(length: number): Task {
  let last = createTask({ project_id: project.id, title: 'Root' });
  for (let at = 1; at < length; at++) {
    const next = createTask({ project_id: project.id, title: `Level ${at}` });
    last = setTask(next.id, { called_by: last.id }) ?? next;
  }
  return last;
}
const callOf = (flow: string): Stage => ({ id: 'c', name: 'Call', agent_id: '', kind: STEP.call, settings: { flow } });

test('a call step deep in a chain of calls stops for a person with the reason and starts nothing', () => {
  const deepest = chain(MAX_CALL_DEPTH);
  const result = callStep(deepest, callOf(leaf.id));
  expect(result).toMatchObject({ kind: RESULT.holds });
  expect(calledBy(deepest)).toHaveLength(0);
  const allowed = chain(MAX_CALL_DEPTH - 1);
  expect(callStep(allowed, callOf(leaf.id)).kind).toBe(RESULT.waits);
  expect(calledBy(allowed)).toHaveLength(1);
});

test('an each step that would pass the number of tasks started from one task starts none of them', () => {
  const root = createTask({ project_id: project.id, title: 'Many' });
  for (let at = 0; at < MAX_TASKS_FROM_ONE - 1; at++) setTask(createTask({ project_id: project.id, title: `Child ${at}` }).id, { called_by: root.id });
  const each: Stage = { id: 'e', name: 'Each', agent_id: '', kind: STEP.each, settings: { flow: leaf.id, list: 'a,b', item: 'x' } };
  expect(eachStep(root, each)).toMatchObject({ kind: RESULT.holds });
  expect(calledBy(root)).toHaveLength(MAX_TASKS_FROM_ONE - 1);
});

test('a pipeline that calls itself, directly or through another, is not published', () => {
  const first = run(pipelineSave, { name: 'First', steps: [{ name: 'Look', type: STEP.human }] }, operator);
  const second = run(pipelineSave, { name: 'Second', steps: [{ name: 'Back', type: STEP.call, settings: { flow: first.id } }] }, operator);
  expect(() => run(pipelineSave, { id: first.id, name: 'First', steps: [{ name: 'Again', type: STEP.call, settings: { flow: first.id } }] }, operator)).toThrow(/First → First/);
  expect(() => run(pipelineSave, { id: first.id, name: 'First', steps: [{ name: 'Out', type: STEP.call, settings: { flow: second.id } }] }, operator)).toThrow(/First → Second → First/);
  const out: Stage = { id: 'c', name: 'Out', agent_id: '', kind: STEP.call, settings: { flow: second.id } };
  updatePipeline(first.id, { stages: [out], edges: [{ from: START, to: out.id, on: PASS }, { from: out.id, to: END, on: PASS }, { from: out.id, to: END, on: 'fail' }] });
  expect(() => run(pipelinePublish, { id: first.id }, operator)).toThrow(/First → Second → First/);
});

test('a fork deep in a chain of calls stops for a person with the reason and starts no branch', async () => {
  const deepest = chain(MAX_CALL_DEPTH);
  const forking = run(pipelineSave, { name: 'Forking', steps: [{ name: 'Look', type: STEP.human }] }, operator);
  const left: Stage = { id: 'l', name: 'Left', agent_id: '', kind: STEP.human };
  const right: Stage = { id: 'r', name: 'Right', agent_id: '', kind: STEP.human };
  const meet: Stage = { id: 'j', name: 'Meet', agent_id: '', kind: STEP.join };
  updatePipeline(forking.id, { stages: [left, right, meet], edges: [{ from: START, to: left.id, on: PASS }, { from: START, to: right.id, on: PASS }, { from: left.id, to: meet.id, on: PASS }, { from: right.id, to: meet.id, on: PASS }, { from: meet.id, to: END, on: PASS }] });
  publishFlow(forking.id, 'test');
  const task = setTask(deepest.id, { pipeline_id: forking.id }) ?? deepest;
  const result = await joinStep(task, project, meet);
  expect(result).toMatchObject({ kind: RESULT.holds });
  expect(calledBy(task)).toHaveLength(0);
});
