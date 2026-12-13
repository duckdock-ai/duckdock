import { outdatedSteps, type Outdated, type RanStep, type StepPins, type Trial, type TrialGraph, type TrialStep } from '../../../server/src/shapes/trial.shared';
import { END, PASS, START, stepType, type PipelineGraph } from '../platform/api';
import type { Dict } from '../platform/i18n';
import type { LineMark, MarkTone, StepMark } from './Flow';
import type { RunShown } from './flowRun';

const failed = (step: TrialStep) => step.source === 'broke' || stepType(step.kind)?.outcomes.find((o) => o.id === step.outcome)?.failure === true;
function toneOf(step: TrialStep): MarkTone {
  if (failed(step)) return 'failed';
  switch (step.source) {
    case 'pinned': return 'pinned';
    case 'off': return 'skipped';
    case 'held': case 'waits': return 'waiting';
    case 'unpinned': return 'unpinned';
    default: return 'passed';
  }
}
const graphOf = (g: Pick<PipelineGraph, 'stages' | 'edges'>): TrialGraph => ({ stages: g.stages, edges: g.edges });
const ranOf = (trial: Trial): RanStep[] => trial.steps.filter((s) => s.outcome).map((s) => ({ step: s.step, started: s.started, pinned: s.source === 'pinned' }));

export const trialOutdated = (trial: Trial, now: Pick<PipelineGraph, 'stages' | 'edges'>, pins: StepPins): Record<string, Outdated> => outdatedSteps(trial.graph, graphOf(now), ranOf(trial), pins);

export function runOutdated(run: RunShown, draft: (Pick<PipelineGraph, 'stages' | 'edges'> & { pins?: StepPins }) | undefined): Record<string, Outdated> {
  if (!draft) return {};
  const ran = run.steps.filter((s) => !s.part_of && s.status === 'done').map((s) => ({ step: s.node_id, started: s.started, pinned: false }));
  return outdatedSteps(graphOf(run.graph), graphOf(draft), ran, draft.pins ?? {});
}

export function withOutdated(marks: Record<string, StepMark>, outdated: Record<string, Outdated>, t: Dict): Record<string, StepMark> {
  const next = { ...marks };
  for (const [id, why] of Object.entries(outdated)) next[id] = { tone: 'outdated', label: t.canvas.tones.outdated, hint: t.canvas.outdated[why], ...(marks[id]?.count === undefined ? {} : { count: marks[id]?.count }) };
  return next;
}

export function trialMarks(trial: Trial, t: Dict): { marks: Record<string, StepMark>; lineMarks: Record<string, LineMark> } {
  const marks: Record<string, StepMark> = {};
  const lineMarks: Record<string, LineMark> = {};
  for (const step of trial.steps) {
    const tone = toneOf(step);
    const outcome = step.outcome && step.outcome !== PASS ? t.steps.outcomes[step.outcome] ?? step.outcome : '';
    marks[step.step] = { tone, label: outcome && tone !== 'unpinned' ? `${t.canvas.tones[tone]} · ${outcome}` : t.canvas.tones[tone], count: (marks[step.step]?.count ?? 0) + 1 };
    const line = step.from ? `${step.from}:${step.on ?? PASS}` : `${START}:${PASS}`;
    lineMarks[line] = { tone: 'taken', count: (lineMarks[line]?.count ?? 0) + 1 };
  }
  if (trial.steps.length) marks[START] = { tone: 'passed', label: t.canvas.tones.passed };
  if (trial.ended_by === 'done') marks[END] = { tone: 'passed', label: t.canvas.tones.passed };
  const last = trial.steps.at(-1);
  if (last?.outcome && trial.ended_by === 'done') lineMarks[`${last.step}:${last.outcome}`] = { tone: 'taken', count: (lineMarks[`${last.step}:${last.outcome}`]?.count ?? 0) + 1 };
  return { marks, lineMarks };
}
