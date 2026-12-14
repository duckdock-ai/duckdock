import { dropWorktree, throwawayCopy } from '../platform/git.js';
import { newId, type Project, type Stage, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { RESULT, type StepResult } from '../shapes/stepResult.shared.js';
import type { StepPin, StepPins, TrialEnd, TrialSource, TrialStep } from '../shapes/trial.shared.js';
import { entryOf, moveBy, nextOf, type Flow } from './route.js';
import { stepRun } from './stepRegistry.js';
import { CHECK_TIMEOUT_MS, policyOf } from './stepPolicy.js';
import type { TrialTask } from './stepText.js';

const MAX_TRIAL_STEPS = 60;
const kept = (output: unknown) => (output === undefined || output === null ? '' : JSON.stringify(output) ?? '');
const whyOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

interface Walk { flow: Flow; pins: StepPins; task: Task; project: Project; idle: (stage: Stage) => boolean }
export interface Walked { steps: TrialStep[]; ended_by: TrialEnd; why: string }
interface Came { from: string | null; on: string | null }
type Outcome = { kind: 'ended'; source: TrialSource; outcome: string; note: string; output: unknown } | { kind: 'stopped'; source: TrialSource; ended_by: TrialEnd; why: string; output?: unknown };

const fromPin = (pin: StepPin): Outcome => ({ kind: 'ended', source: 'pinned', outcome: pin.outcome, note: pin.note, output: pin.output });
function fromResult(result: StepResult): Outcome {
  switch (result.kind) {
    case RESULT.ends: return { kind: 'ended', source: 'ran', outcome: result.outcome, note: result.note ?? '', output: result.output ?? null };
    case RESULT.holds: return { kind: 'stopped', source: 'held', ended_by: 'held', why: result.text };
    case RESULT.waits: return { kind: 'stopped', source: 'waits', ended_by: 'waits', why: m().trialWaits(new Date(result.until).toISOString()) };
    default: { const never: never = result; return never; }
  }
}

interface Copy { made: () => Promise<string>; drop: () => Promise<void> }
function throwaway(project: Project, task: Task): Copy {
  let path: string | null = null;
  const name = newId();
  return {
    made: async () => { path ??= await throwawayCopy(project, task.branch, name); return path; },
    drop: async () => { if (path) await dropWorktree(project, path); },
  };
}

async function performed(stage: Stage, walk: Walk, copy: Copy, earlier: TrialTask['trial']): Promise<Outcome> {
  if (walk.idle(stage)) return { kind: 'ended', source: 'off', outcome: PASS, note: m().trialPassedOff(stage.name), output: null };
  const pin = walk.pins[stage.id];
  if (pin) return fromPin(pin);
  const run = stepRun(stage.kind);
  if (!run?.trial) return { kind: 'stopped', source: 'unpinned', ended_by: 'unpinned', why: m().trialNeedsPin(stage.name) };
  try {
    const worktree = run.inWorktree ? await copy.made() : null;
    const task: TrialTask = { ...walk.task, id: `trial-${newId()}`, run_id: null, worktree, trial: earlier };
    return fromResult(await run.run({ task, project: walk.project, stage, timeoutMs: policyOf(stage).timeoutMs || CHECK_TIMEOUT_MS }));
  } catch (e) { return { kind: 'stopped', source: 'broke', ended_by: 'broke', why: m().trialBroke(stage.name, whyOf(e)) }; }
}

export async function walkTrial(walk: Walk): Promise<Walked> {
  const copy = throwaway(walk.project, walk.task);
  const steps: TrialStep[] = [];
  const earlier: TrialTask['trial'] = [];
  let at = entryOf(walk.flow, null);
  let came: Came = { from: null, on: null };
  let loops = 0;
  try {
    if (!at) return { steps, ended_by: 'stuck', why: m().startNotConnected };
    while (steps.length < MAX_TRIAL_STEPS) {
      const started = Date.now();
      const done = await performed(at, walk, copy, [...earlier]);
      const base = { step: at.id, name: at.name, kind: at.kind, from: came.from, on: came.on, started, ended: Date.now() };
      if (done.kind === 'stopped') { steps.push({ ...base, source: done.source, outcome: null, note: done.why, output: done.output ?? null }); return { steps, ended_by: done.ended_by, why: done.why }; }
      steps.push({ ...base, source: done.source, outcome: done.outcome, note: done.note, output: done.output });
      earlier.push({ name: at.name, note: done.note, output: kept(done.output) });
      const move = moveBy(walk.flow, at, done.outcome, loops, walk.idle);
      if (move.kind === 'done') return { steps, ended_by: 'done', why: '' };
      if (move.kind === 'stuck') return { steps, ended_by: 'stuck', why: m().trialStuck(at.name, m().trialStuckWhy[move.why]) };
      came = { from: at.id, on: done.outcome };
      at = nextOf(move);
      loops = move.loops;
    }
    return { steps, ended_by: 'limit', why: m().trialLimit(MAX_TRIAL_STEPS) };
  } finally { await copy.drop(); }
}
