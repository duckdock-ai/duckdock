import { z } from 'zod';
import { getPipeline, getProject, type Stage } from '../db.js';
import { CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { outcomesOf } from '../shapes/outcomes.shared.js';
import { byHuman } from '../shapes/performers.shared.js';
import { entryOf, moveBy, nextOf, type Flow } from './route.js';
import { stepRun } from './stepRegistry.js';
import { stepType } from './steps.js';

const MAX_TRY_STEPS = 200;
const DONE = 'done';
interface Walked { step: string; outcome: string; next?: string; rework?: boolean; stuck?: string }
const outcomeIds = (stage: Stage) => outcomesOf(stepType(stage.kind)?.outcomes, stage).map((o) => o.id);
const standing = (stage: Stage, loops: number) => ({ id: stage.id, name: stage.name, kind: stage.kind, person: byHuman(stepType(stage.kind)), outcomes: outcomeIds(stage), loops });

export function walkPipeline(flow: Flow, outcomes: string[], idle: (stage: Stage) => boolean) {
  let at = entryOf(flow, null);
  let loops = 0;
  const path: Walked[] = [];
  if (!at) return { path, at: null, ended: 'noStart' };
  for (const outcome of outcomes) {
    const allowed = outcomeIds(at);
    if (!allowed.includes(outcome)) throw new CommandError('invalid', m().tryOutcomeUnknown(at.name, outcome, allowed.join(', ')));
    const move = moveBy(flow, at, outcome, loops, idle);
    if (move.kind === 'done') { path.push({ step: at.name, outcome, next: DONE }); return { path, at: null, ended: DONE }; }
    if (move.kind === 'stuck') { path.push({ step: at.name, outcome, stuck: move.why }); return { path, at: null, ended: move.why }; }
    const next = nextOf(move);
    path.push({ step: at.name, outcome, next: next.name, rework: move.rework });
    at = next;
    loops = move.loops;
  }
  return { path, at: standing(at, loops), ended: null };
}

export const pipelineTryRun = define({
  name: 'pipeline.try_run',
  effect: 'read',
  description: "Walk a pipeline's saved draft without running anything: give, in order, the outcome each step it reaches ends with, and get the path a task would take by the engine's own rules (rework rounds and their limit, steps idle in the project skipped), the step it stands on now with the outcomes that step can end with, and how the walk ended: done, stuck and why, or still going. Check a pipeline with it before publishing.",
  input: z.object({ id: z.string(), project_id: z.string().optional(), outcomes: z.array(z.string()).max(MAX_TRY_STEPS).default([]) }),
  run: ({ id, project_id, outcomes }) => {
    const flow = getPipeline(id);
    if (!flow) throw new CommandError('not_found', m().pipelineMissing);
    const project = project_id ? getProject(project_id) : undefined;
    return walkPipeline(flow, outcomes, (stage) => stage.policy?.off === true || (!!project && stepRun(stage.kind)?.idle?.(project) === true));
  },
});
