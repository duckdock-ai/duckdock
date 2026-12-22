import { z } from 'zod';
import { runFacts } from '../projects/score.js';
import type { RunFacts } from '../shapes/score.shared.js';
import { noLayout, storedEdges, storedForm, storedLayout, storedStages, flowStore, getPipeline, getTask, listPipelines, newId, setTask, updatePipeline, type FlowRun, type FlowStep, type FlowVersion, type Pipeline, type PipelineEdge, type PipelineLayout, type Stage, type StartForm, type Task } from '../db.js';
import { stepType } from './steps.js';
import type { Billed as Spent } from '../shapes/tokens.shared.js';
import { parseJson } from '../platform/stored.js';
import { announce } from '../platform/lifecycle.js';

const OUTPUT_MAX = 20_000;
const kept = (output: unknown): string => {
  if (output === undefined || output === null) return '';
  const text = JSON.stringify(output) ?? '';
  return text.length <= OUTPUT_MAX ? text : JSON.stringify({ truncated: true, text: text.slice(0, OUTPUT_MAX) });
};

const graphShape = z.object({ stages: storedStages, edges: storedEdges, max_loops: z.number(), layout: storedLayout.catch(noLayout), inputs: storedForm.default(null) });
interface Graph { stages: Stage[]; edges: PipelineEdge[]; max_loops: number; layout: PipelineLayout; inputs: StartForm | null }
const graphOf = (p: Pipeline): Graph => ({ stages: p.stages, edges: p.edges, max_loops: p.max_loops, layout: p.layout, inputs: p.inputs });
function readGraph(v: FlowVersion): Graph {
  return parseJson(v.graph, graphShape);
}
const route = (g: Graph): string => JSON.stringify({ stages: g.stages, edges: g.edges, max_loops: g.max_loops, inputs: g.inputs });

function asPipeline(p: Pick<Pipeline, 'id' | 'name' | 'purpose' | 'created' | 'published_id'>, v: FlowVersion): Pipeline {
  return { id: p.id, name: p.name, purpose: p.purpose, created: p.created, published_id: p.published_id, version_id: v.id, ...readGraph(v) };
}

export function versionGraph(versionId: string): (Graph & { n: number }) | undefined {
  const v = versionId ? flowStore.version(versionId) : undefined;
  return v ? { ...readGraph(v), n: v.n } : undefined;
}

export function flowChanged(p: Pipeline): boolean {
  const v = p.published_id ? flowStore.version(p.published_id) : undefined;
  return !v || route(readGraph(v)) !== route(graphOf(p));
}

export function publishFlow(flowId: string, author: string, said: { name: string; note: string } = { name: '', note: '' }): FlowVersion | undefined {
  const p = getPipeline(flowId);
  if (!p) return undefined;
  const last = flowStore.versionsOf(flowId)[0];
  const published = p.published_id ? flowStore.version(p.published_id) : undefined;
  if (published && !flowChanged(p)) return published;
  const v: FlowVersion = { id: newId(), flow_id: flowId, n: (last?.n ?? 0) + 1, graph: JSON.stringify(graphOf(p)), name: said.name, note: said.note, author, created: Date.now() };
  flowStore.addVersion(v);
  flowStore.publish(flowId, v.id);
  return v;
}

export function restoreFlow(flowId: string, versionId: string): boolean {
  const v = flowStore.version(versionId);
  if (!v || v.flow_id !== flowId) return false;
  updatePipeline(flowId, readGraph(v));
  return true;
}

export function upgradeFlowVersions(): void {
  for (const p of listPipelines()) if (!p.published_id) publishFlow(p.id, '');
}

export function flowOf(task: Pick<Task, 'pipeline_id' | 'run_id'>): Pipeline | undefined {
  const p = getPipeline(task.pipeline_id);
  if (!p) return undefined;
  const run = current(task);
  const v = (run?.version_id ? flowStore.version(run.version_id) : undefined) ?? (p.published_id ? flowStore.version(p.published_id) : undefined);
  return v ? asPipeline(p, v) : p;
}

type VersionShown = { n: number; stages: Stage[]; edges: PipelineEdge[]; max_loops: number; layout: PipelineLayout };
export function flowsInUse(): { versions: Record<string, VersionShown>; tasks: Record<string, string> } {
  const versions: Record<string, VersionShown> = {};
  const add = (id: string | null) => {
    const v = id && !versions[id] ? flowStore.version(id) : undefined;
    if (v) { const g = readGraph(v); versions[v.id] = { n: v.n, stages: g.stages, edges: g.edges, max_loops: g.max_loops, layout: g.layout }; }
  };
  for (const p of listPipelines()) add(p.published_id);
  const tasks: Record<string, string> = {};
  for (const row of flowStore.pinned()) { add(row.version_id); tasks[row.task_id] = row.version_id; }
  return { versions, tasks };
}

function current(task: Pick<Task, 'run_id'>): FlowRun | undefined {
  const run = task.run_id ? flowStore.run(task.run_id) : undefined;
  return run && !run.ended ? run : undefined;
}

export function stepBegins(task: Task, pipeline: Pipeline, stage: Stage, input: string, fresh = false): void {
  const now = Date.now();
  let run = current(task);
  if (run && fresh) { stepEnds(task.id, { status: 'stopped' }); flowStore.endRun(run.id, 'stopped', now); run = undefined; }
  if (!run) {
    run = { id: newId(), project_id: task.project_id, task_id: task.id, flow_id: pipeline.id, flow_name: pipeline.name, version_id: pipeline.version_id ?? '', status: 'running', source: 'task', input: '{}', started: now, ended: null };
    flowStore.addRun(run);
    setTask(task.id, { run_id: run.id }, false);
  }
  const open = flowStore.openStep(run.id);
  if (open?.node_id === stage.id) return;
  if (open) flowStore.endStep(open.id, { status: 'stopped', outcome: null, output: open.output, note: open.note, ended: now });
  flowStore.addStep({
    id: newId(), run_id: run.id, seq: flowStore.steps(run.id).length + 1, node_id: stage.id, name: stage.name, kind: stage.kind,
    performer: stepType(stage.kind)?.performer ?? '', status: 'running', outcome: null, input, output: '', note: '', started: now, ended: null, tokens_in: 0, tokens_out: 0, tries: 0,
  });
}

export function stepEnds(taskId: string, end: { status: Exclude<FlowStep['status'], 'running'>; outcome?: string; output?: unknown; note?: string }): void {
  const task = getTask(taskId);
  const run = task && current(task);
  const open = run && flowStore.openStep(run.id);
  if (!open) return;
  flowStore.endStep(open.id, { status: end.status, outcome: end.outcome ?? null, output: kept(end.output), note: end.note ?? '', ended: Date.now() });
  announce('stepFinished', { taskId, step: open.name, kind: open.kind, outcome: end.outcome ?? end.status });
}

export function stepStarted(taskId: string): number {
  const task = getTask(taskId);
  const run = task && current(task);
  return (run && flowStore.openStep(run.id)?.started) ?? Date.now();
}

const SAME_VISIT: FlowStep['status'][] = ['held', 'stopped'];
export function stepVisitStarted(taskId: string): number {
  const task = getTask(taskId);
  const run = task && current(task);
  const steps = run ? flowStore.steps(run.id) : [];
  const open = steps.at(-1);
  if (!open || open.status !== 'running') return Date.now();
  let started = open.started;
  for (let at = steps.length - 2; at >= 0; at -= 1) {
    const before = steps[at];
    if (!before || before.node_id !== open.node_id || !SAME_VISIT.includes(before.status)) break;
    started = before.started;
  }
  return started;
}

export function stepFailed(taskId: string): number {
  const task = getTask(taskId);
  const run = task && current(task);
  const open = run && flowStore.openStep(run.id);
  if (!open) return 1;
  flowStore.addTry(open.id);
  return open.tries + 1;
}

export function stepTryBack(taskId: string): void {
  const task = getTask(taskId);
  const run = task && current(task);
  const open = run && flowStore.openStep(run.id);
  if (open) flowStore.giveTryBack(open.id);
}

export function stepInterrupted(taskId: string): { times: number; performer: string; name: string } | null {
  const task = getTask(taskId);
  const run = task && current(task);
  const open = run && flowStore.openStep(run.id);
  return open ? { times: flowStore.addInterruption(open.id), performer: open.performer, name: open.name } : null;
}

export function stepSpent(taskId: string, spent: Spent): void {
  const task = getTask(taskId);
  const run = task && current(task);
  const open = run && flowStore.openStep(run.id);
  if (open && spent.tokens_in + spent.tokens_out > 0) flowStore.addTokens(open.id, spent);
}

export function runEnds(taskId: string, status: Exclude<FlowRun['status'], 'running'>): void {
  const task = getTask(taskId);
  const run = task && current(task);
  if (!run) return;
  stepEnds(taskId, { status: 'stopped' });
  flowStore.endRun(run.id, status, Date.now());
}

export const taskRuns = (taskId: string): (FlowRun & { steps: FlowStep[]; facts: RunFacts })[] => flowStore.runsOf(taskId).map((run) => { const steps = flowStore.steps(run.id); return { ...run, steps, facts: runFacts(steps, run) }; });
