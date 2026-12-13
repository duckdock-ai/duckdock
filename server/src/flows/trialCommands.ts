import { z } from 'zod';
import { flowStore, getPipeline, getProject, getTask, newId, trialStore, updatePipeline, type Pipeline, type Stage } from '../db.js';
import { actorName, CommandError, define } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { outcomesOf } from '../shapes/outcomes.shared.js';
import { MAX_PIN_CHARS, MAX_PIN_NOTE_CHARS, type StepPin, type Trial } from '../shapes/trial.shared.js';
import { drawn, graphEdge, graphStage, MAX_STEPS } from './pipelineCommands.js';
import { stepRun, stepType } from './stepRegistry.js';
import { walkTrial } from './trial.js';

const PASSES_SHOWN = 10;
const TRIALS_SHOWN = 20;

function draftOf(id: string): Pipeline {
  const p = getPipeline(id);
  if (!p) throw new CommandError('not_found', m().noSuchPipeline);
  return p;
}
function stepOf(p: Pipeline, given: string): Stage {
  const stage = p.stages.find((s) => s.id === given || s.name === given);
  if (!stage) throw new CommandError('invalid', m().pinStepUnknown(given));
  return stage;
}
const stepOfPipeline = z.object({ id: z.string().describe('Pipeline id'), step: z.string().describe('The step, by name or id') });
const reached = (id: string, step: string) => { const p = draftOf(id); return { p, stage: stepOf(p, step) }; };
const storedOutput = (text: string): unknown => (text ? readJson(text, z.unknown(), text) : null);

function pinFrom(p: Pipeline, stage: Stage, from: string): StepPin {
  const pass = flowStore.run(from)?.flow_id === p.id ? flowStore.steps(from).findLast((one) => one.node_id === stage.id && one.status === 'done' && one.outcome) : undefined;
  if (pass?.outcome) return { outcome: pass.outcome, note: pass.note, output: storedOutput(pass.output), at: Date.now(), from };
  const trial = trialStore.one(from);
  const tried = trial?.flow_id === p.id ? trial.steps.findLast((one) => one.step === stage.id && one.outcome) : undefined;
  if (tried?.outcome) return { outcome: tried.outcome, note: tried.note, output: tried.output, at: Date.now(), from };
  throw new CommandError('invalid', m().pinNothingIn(stage.name));
}

function pinWritten(given: { outcome?: string | undefined; note?: string | undefined; output?: unknown }): StepPin {
  if (!given.outcome) throw new CommandError('invalid', m().pinOutcomeNeeded);
  return { outcome: given.outcome, note: given.note ?? '', output: given.output ?? null, at: Date.now(), from: null };
}

function refuseWrongPin(stage: Stage, pin: StepPin) {
  const known = outcomesOf(stepType(stage.kind)?.outcomes, stage).map((o) => o.id);
  if (!known.includes(pin.outcome)) throw new CommandError('invalid', m().pinOutcomeUnknown(stage.name, pin.outcome, known.join(', ')));
  if ((JSON.stringify(pin.output) ?? '').length > MAX_PIN_CHARS) throw new CommandError('invalid', m().pinTooLarge(MAX_PIN_CHARS));
}

export const pipelinePin = define({
  name: 'pipeline.pin',
  effect: 'write',
  description: 'Pin the output of one step of a pipeline draft for trial runs: in a trial the step is not performed and ends with the pinned outcome, note and output instead, so later steps get its values. Pins never act on real tasks. Take the output from a past run or trial with one argument (from), or write a sample (outcome, note, output). Agent and person steps need a pin for a trial to go past them.',
  input: z.object({
    id: z.string().describe('Pipeline id'),
    step: z.string().describe('The step, by name or id'),
    from: z.string().optional().describe('Id of a real run (pipeline.runs) or of a trial (pipeline.trials) whose output of this step to pin'),
    outcome: z.string().optional().describe('For a written sample: the outcome the step ends with, one of its outcomes such as pass'),
    note: z.string().max(MAX_PIN_NOTE_CHARS).optional().describe('For a written sample: what the step says it did; later steps read it as {{previous}} or {{step.Name}}'),
    output: z.unknown().optional().describe('For a written sample: the fields the step gives, a JSON value; later steps read them as {{step.Name.path}}'),
  }),
  run: ({ id, step, from, outcome, note, output }) => {
    const p = draftOf(id);
    const stage = stepOf(p, step);
    const pin = from ? pinFrom(p, stage, from) : pinWritten({ outcome, note, output });
    refuseWrongPin(stage, pin);
    updatePipeline(id, { pins: { ...p.pins, [stage.id]: pin } });
    return { step: stage.id, pin };
  },
});

export const pipelineUnpin = define({
  name: 'pipeline.unpin',
  effect: 'write',
  description: 'Remove the pinned output of a step of a pipeline draft; in the next trial the step is performed again, or the trial stops at it when it is an agent or person step.',
  input: stepOfPipeline,
  run: ({ id, step }) => {
    const { p, stage } = reached(id, step);
    updatePipeline(id, { pins: Object.fromEntries(Object.entries(p.pins ?? {}).filter(([pinned]) => pinned !== stage.id)) });
    return { step: stage.id, pinned: false };
  },
});

export const pipelineStepOutputs = define({
  name: 'pipeline.step_outputs',
  effect: 'read',
  description: 'The latest real outputs of one step of a pipeline, newest first: the run, the task, the outcome, the note and the fields. Use a run id from here as `from` of pipeline.pin.',
  input: stepOfPipeline,
  run: ({ id, step }) => {
    const { p, stage } = reached(id, step);
    return trialStore.passesOf(p.id, stage.id, PASSES_SHOWN).map((pass) => ({ run_id: pass.run_id, task_title: pass.task_title ?? '', outcome: pass.outcome, note: pass.note, output: storedOutput(pass.output), ended: pass.ended }));
  },
});

export const pipelineTrial = define({
  name: 'pipeline.trial',
  effect: 'write',
  description: "Try the path of a pipeline draft for real on a sample task, without the board: conditions, switches, commands, checks, requests and service actions are performed for real (commands and checks in a throwaway copy of the task's branch, removed afterwards), agent and person steps and the steps that would change the board, branches or code take their pinned outputs (pipeline.pin), and the trial stops at the first such step without a pin. The task itself does not move and its branch is not touched. Give stages and edges to try an unsaved graph. Answers with every step in order: how it was done (ran, pinned, off, held, waits, unpinned, broke), the line it came by, its outcome, note and output, and how the trial ended.",
  input: z.object({
    id: z.string().describe('Pipeline id'),
    task_id: z.string().describe('The sample task: a task of the project whose fields the steps read'),
    stages: z.array(graphStage).max(MAX_STEPS).optional().describe('An unsaved graph to try instead of the saved draft, in the shape of pipeline.graph'),
    edges: z.array(graphEdge).optional(),
  }),
  run: async ({ id, task_id, stages, edges }, actor): Promise<Trial> => {
    const p = draftOf(id);
    const task = getTask(task_id);
    if (!task) throw new CommandError('not_found', m().taskNotFound);
    const project = getProject(task.project_id);
    if (!project) throw new CommandError('invalid', m().trialTaskWrong);
    const graph = stages ? drawn(stages, edges, null) : { stages: p.stages, edges: p.edges };
    const started = Date.now();
    const walked = await walkTrial({ flow: { ...graph, max_loops: p.max_loops }, pins: p.pins ?? {}, task, project, idle: (stage) => stage.policy?.off === true || stepRun(stage.kind)?.idle?.(project) === true });
    const trial: Trial = { id: newId(), flow_id: p.id, project_id: project.id, task_id: task.id, task_title: task.title, author: actorName(actor), ...walked, graph, started, ended: Date.now() };
    trialStore.add(trial);
    return trial;
  },
});

export const pipelineTrials = define({
  name: 'pipeline.trials',
  effect: 'read',
  description: 'The latest trial runs of a pipeline, newest first, each with the graph it ran on and every step it walked.',
  input: z.object({ id: z.string().describe('Pipeline id'), limit: z.number().int().min(1).max(TRIALS_SHOWN).optional() }),
  run: ({ id, limit }): Trial[] => trialStore.of(draftOf(id).id, limit ?? TRIALS_SHOWN),
});
