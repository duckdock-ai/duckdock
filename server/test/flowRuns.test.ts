import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { run } from '../src/platform/command.js';
import { createPipeline, flowStore, newId, type FlowStep } from '../src/db.js';
import { publishFlow } from '../src/flows/flow.js';
import { pipelineCounts, pipelineRun, pipelineRuns } from '../src/flows/flowRunCommands.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { PASS, START, type Stage } from '../src/shapes/pipeline.shared.js';
import { END } from '../src/flows/steps.js';

const operator = { kind: 'operator' } as const;
const work: Stage = { id: 'w', name: 'Build', agent_id: '', kind: STEP.work };
const review: Stage = { id: 'r', name: 'Review', agent_id: '', kind: STEP.review };
const STARTED = 1_000;
const MINUTE = 60_000;

function step(runId: string, seq: number, stage: Stage, status: FlowStep['status'], outcome: string | null): FlowStep {
  return { id: newId(), run_id: runId, seq, node_id: stage.id, name: stage.name, kind: stage.kind, performer: 'agent', status, outcome, input: '', output: '', note: '', started: STARTED + seq * MINUTE, ended: status === 'running' ? null : STARTED + (seq + 1) * MINUTE, tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0, cache_write_hour: 0, weighted: 0, tries: 0, interrupted: 0, part_of: null };
}

test('a run of a pipeline is listed with its version and state, and read back with the graph it ran on', () => {
  const flow = createPipeline({ name: 'Runs', stages: [work, review], edges: [{ from: START, to: 'w', on: PASS }, { from: 'w', to: 'r', on: PASS }, { from: 'r', to: 'w', on: 'changes' }, { from: 'r', to: END, on: PASS }], layout: { steps: { w: { x: 1, y: 2 } }, bends: { 'r:changes': [10, 20, 30] } } });
  const version = publishFlow(flow.id, 'test');
  const runId = newId();
  flowStore.addRun({ id: runId, project_id: '', task_id: null, flow_id: flow.id, flow_name: flow.name, version_id: version?.id ?? '', status: 'stopped', source: 'task', input: '{}', started: STARTED, ended: STARTED + MINUTE * 5 });
  flowStore.addStep(step(runId, 1, work, 'done', PASS));
  flowStore.addStep(step(runId, 2, review, 'done', 'changes'));
  flowStore.addStep(step(runId, 3, work, 'failed', null));

  const [listed] = run(pipelineRuns, { id: flow.id }, operator);
  expect(listed).toMatchObject({ id: runId, version: version?.n, status: 'failed', step: 'Build' });

  const shown = run(pipelineRun, { id: runId }, operator);
  expect(shown.graph.layout.bends).toEqual({ 'r:changes': [10, 20, 30] });
  expect(shown.steps.map((s) => s.node_id)).toEqual(['w', 'r', 'w']);
  expect(() => run(pipelineRun, { id: 'missing' }, operator)).toThrow();
});

test('the counts of a pipeline say how often each step passed or failed and each line was taken in the period', () => {
  const flow = createPipeline({ name: 'Counted', stages: [work, review], edges: [{ from: START, to: 'w', on: PASS }, { from: 'w', to: 'r', on: PASS }, { from: 'r', to: 'w', on: 'changes' }, { from: 'r', to: END, on: PASS }] });
  const version = publishFlow(flow.id, 'test');
  const recent = Date.now() - MINUTE;
  const walk = (started: number, steps: [Stage, FlowStep['status'], string | null][]) => {
    const runId = newId();
    flowStore.addRun({ id: runId, project_id: '', task_id: null, flow_id: flow.id, flow_name: flow.name, version_id: version?.id ?? '', status: 'done', source: 'task', input: '{}', started, ended: started + MINUTE });
    steps.forEach(([stage, status, outcome], i) => flowStore.addStep(step(runId, i + 1, stage, status, outcome)));
  };
  walk(recent, [[work, 'done', PASS], [review, 'done', 'changes'], [work, 'done', PASS], [review, 'done', PASS]]);
  walk(recent, [[work, 'failed', null]]);
  walk(STARTED, [[work, 'done', PASS]]);

  const counts = run(pipelineCounts, { id: flow.id, days: 7 }, operator);
  expect(counts.runs).toBe(2);
  expect(counts.steps).toEqual({ w: { passed: 2, failed: 1 }, r: { passed: 2, failed: 0 } });
  expect(counts.lines).toEqual({ [`${START}:${PASS}`]: 2, [`w:${PASS}`]: 2, 'r:changes': 1, [`r:${PASS}`]: 1 });
});
