import { z } from 'zod';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { flowStore, getPipeline, getTask, type FlowRun, type FlowStep } from '../db.js';
import { versionGraph } from './flow.js';
import { PERFORMER } from '../shapes/performers.shared.js';
import { PASS, START } from '../shapes/pipeline.shared.js';
import { stepType } from './stepRegistry.js';

const RUNS_SHOWN = 50;
const MAX_RUNS = 200;
export const RUN_SHOWN = ['running', 'waiting', 'done', 'failed', 'stopped'] as const;
type RunShown = (typeof RUN_SHOWN)[number];

function shownStatus(run: FlowRun, steps: FlowStep[]): RunShown {
  const last = steps.findLast((s) => !s.part_of);
  if (run.status === 'running') return last && (last.status === 'held' || (last.status === 'running' && last.performer === PERFORMER.human)) ? 'waiting' : 'running';
  if (run.status === 'done') return 'done';
  return last?.status === 'failed' ? 'failed' : 'stopped';
}

export const pipelineRuns = define({
  name: 'pipeline.runs',
  effect: 'read',
  description: 'The recent runs of a pipeline, newest first: which task walked it, on which version, the state of the run (running, waiting for a person, done, failed, stopped), when it started and ended, and the step it is at or stopped on.',
  input: z.object({ id: z.string().describe('Pipeline id'), limit: z.number().int().min(1).max(MAX_RUNS).optional() }),
  run: ({ id, limit }) => {
    if (!getPipeline(id)) throw new CommandError('not_found', m().noSuchPipeline);
    return flowStore.runsOfFlow(id, limit ?? RUNS_SHOWN).map((run) => {
      const steps = flowStore.steps(run.id);
      return {
        id: run.id, task_id: run.task_id, task_title: run.task_title ?? '', version_id: run.version_id, version: run.version_id ? flowStore.version(run.version_id)?.n ?? null : null,
        status: shownStatus(run, steps), started: run.started, ended: run.ended, step: steps.findLast((s) => !s.part_of)?.name ?? '',
      };
    });
  },
});

export const pipelineRun = define({
  name: 'pipeline.run',
  effect: 'read',
  description: 'One run of a pipeline with everything needed to draw it over the pipeline: the graph of the version it ran on (steps, lines, layout), every step it passed in order with status, outcome, times, note, input and output, and the state of the run.',
  input: z.object({ id: z.string().describe('Run id, from pipeline.runs or from the runs of a task') }),
  run: ({ id }) => {
    const run = flowStore.run(id);
    if (!run) throw new CommandError('not_found', m().noSuchRun);
    const pipeline = getPipeline(run.flow_id);
    const version = versionGraph(run.version_id);
    const graph = version ?? pipeline;
    if (!graph) throw new CommandError('not_found', m().noSuchPipeline);
    const steps = flowStore.steps(run.id);
    return {
      id: run.id, flow_id: run.flow_id, flow_name: run.flow_name, task_id: run.task_id, task_title: (run.task_id && getTask(run.task_id)?.title) || '', version: version?.n ?? null,
      status: shownStatus(run, steps), started: run.started, ended: run.ended,
      graph: { stages: graph.stages, edges: graph.edges, layout: graph.layout }, draft_layout: pipeline?.layout ?? null,
      steps,
    };
  },
});

const DAY_MS = 86_400_000;
const MAX_COUNT_DAYS = 365;
const MAX_COUNTED_RUNS = 500;
interface StepCount { passed: number; failed: number }
const failedBy = (step: FlowStep) => stepType(step.kind)?.outcomes.find((o) => o.id === step.outcome)?.failure === true;
export const pipelineCounts = define({
  name: 'pipeline.counts',
  effect: 'read',
  description: 'How tasks went through a pipeline over the last days: for every step how many times it passed and how many times it failed (broke, or ended by a failing outcome such as "fail"), and for every line ("<from step id>:<outcome>", the start is "$start:pass") how many times a task took it. Counts the latest runs of all versions, at most 500.',
  input: z.object({ id: z.string().describe('Pipeline id'), days: z.number().int().min(1).max(MAX_COUNT_DAYS).describe('How many days back to count') }),
  run: ({ id, days }) => {
    if (!getPipeline(id)) throw new CommandError('not_found', m().noSuchPipeline);
    const since = Date.now() - days * DAY_MS;
    const runs = flowStore.runsOfFlow(id, MAX_COUNTED_RUNS).filter((run) => run.started >= since);
    const steps: Record<string, StepCount> = {};
    const lines: Record<string, number> = {};
    const take = (line: string) => { lines[line] = (lines[line] ?? 0) + 1; };
    for (const run of runs) {
      const walked = flowStore.steps(run.id).filter((step) => !step.part_of);
      if (walked.length) take(`${START}:${PASS}`);
      for (const step of walked) {
        const count = (steps[step.node_id] ??= { passed: 0, failed: 0 });
        if (step.status === 'failed' || failedBy(step)) count.failed += 1;
        else if (step.status === 'done') count.passed += 1;
        if (step.outcome) take(`${step.node_id}:${step.outcome}`);
      }
    }
    return { since, runs: runs.length, capped: runs.length === MAX_COUNTED_RUNS, steps, lines };
  },
});
