import { lineId } from '../../../server/src/shapes/fork.shared';
import { END, PASS, START, type PipelineGraph, type PipelineLayout } from '../platform/api';
import type { Dict } from '../platform/i18n';
import type { LineMark, MarkTone, StepMark } from './Flow';

export type RunState = 'running' | 'waiting' | 'done' | 'failed' | 'stopped';
export interface RunStep { id: string; seq: number; node_id: string; name: string; kind: string; performer: string; status: string; outcome: string | null; input: string; output: string; note: string; started: number; ended: number | null; tokens_in: number; tokens_out: number; cache_read?: number; cache_write?: number; weighted?: number }
export interface RunListed { id: string; task_id: string | null; task_title: string; version_id: string; version: number | null; status: RunState; started: number; ended: number | null; step: string }
export interface RunShown { id: string; flow_id: string; flow_name: string; task_id: string | null; task_title: string; version: number | null; status: RunState; started: number; ended: number | null; graph: PipelineGraph; draft_layout: PipelineLayout | null; steps: RunStep[] }

const HUMAN = 'human';
export const RUN_TONE: Record<RunState, 'accent' | 'warning' | 'success' | 'error' | 'neutral'> = { running: 'accent', waiting: 'warning', done: 'success', failed: 'error', stopped: 'neutral' };

function toneOf(step: RunStep): MarkTone {
  if (step.status === 'held' || (step.status === 'running' && step.performer === HUMAN)) return 'waiting';
  if (step.status === 'running') return 'running';
  if (step.status === 'failed') return 'failed';
  if (step.status === 'stopped') return 'stopped';
  return 'passed';
}

export function runGraph(run: RunShown): PipelineGraph {
  const placed = Object.keys(run.graph.layout.steps).length > 0;
  return placed || !run.draft_layout ? run.graph : { ...run.graph, layout: run.draft_layout };
}

export function runMarks(run: RunShown, t: Dict): { marks: Record<string, StepMark>; lineMarks: Record<string, LineMark> } {
  const top = run.steps;
  const marks: Record<string, StepMark> = {};
  const lineMarks: Record<string, LineMark> = {};
  for (const step of top) {
    const tone = toneOf(step);
    marks[step.node_id] = { tone, label: tone === 'passed' && step.outcome && step.outcome !== PASS ? t.steps.outcomes[step.outcome] ?? step.outcome : t.canvas.tones[tone], count: (marks[step.node_id]?.count ?? 0) + 1 };
    for (const edge of run.graph.edges.filter((e) => e.from === step.node_id && e.on === step.outcome)) {
      const line = lineId(edge);
      lineMarks[line] = { tone: 'taken', count: (lineMarks[line]?.count ?? 0) + 1 };
    }
  }
  if (top.length) {
    for (const edge of run.graph.edges.filter((e) => e.from === START)) lineMarks[lineId(edge)] = { tone: 'taken', count: 1 };
    marks[START] = { tone: 'passed', label: t.canvas.tones.passed };
  }
  if (run.status === 'done') marks[END] = { tone: 'passed', label: t.canvas.tones.passed };
  if (run.status !== 'running' && run.status !== 'waiting') {
    for (const stage of run.graph.stages) marks[stage.id] ??= { tone: 'skipped', label: t.canvas.tones.skipped };
  }
  return { marks, lineMarks };
}
