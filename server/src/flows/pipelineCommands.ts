import { isHeld } from '../shapes/stepResult.shared.js';
import { MAX_ANSWER_HOURS, ON_FAIL, outcomesOf } from '../shapes/outcomes.shared.js';
import { byAgent, byHuman, canTurnOff } from '../shapes/performers.shared.js';
import { z } from 'zod';
import { fieldsOf } from '../platform/fields.shared.js';
import { announce } from '../platform/bus.js';
import { actorName, CommandError, define } from '../platform/command.js';
import { NEW_ITEM } from '../platform/draft.shared.js';
import { flowOf, publishFlow, restoreFlow } from './flow.js';
import { withTask } from './stepText.js';
import { createPipeline, flowStore, deletePipeline, getPipeline, getProject, getTask, listAgents, listPipelines, listTasks, updatePipeline, updateProject, noLayout, storedLayout, END, START, type Pipeline, type PipelineEdge, type PipelineLayout, type Stage } from '../db.js';
import { skillNames } from '../db/skillNames.js';
import { MAX_SUBAGENTS } from '../agents/subagents.shared.js';
import { m } from '../platform/i18n.js';
import { projectStatuses } from '../fields/statuses.js';
import { flowProblems, type FlowProblem } from './route.js';
import { unconfirmedSteps } from './commandStep.js';
import { shownNameKey } from '../platform/names.shared.js';
import { SHARED_ONLY, findConnection, viewerOf } from '../services/connectionOwner.js';
import { serviceSpec } from '../services/serviceRegistry.js';
import { authorService } from '../services/services.shared.js';
import { extensionFlowProblems, type FlowDraft } from './extensionPoints.js';
import { chainTarget, MAX_MEMBERS, MIN_MEMBERS, PASS, stepType, stepTypes, type StepType, chainEdges } from './steps.js';
import { STEP } from '../shapes/steps.shared.js';
import type { StepSetting } from './stepRegistry.js';
import { triedStep } from './serviceStep.js';
import { groupsChecked } from './groupCommands.js';
import type { StepPins } from '../shapes/trial.shared.js';
import { storedFields } from './stepField.js';
import type { StepAnswer } from '../shapes/stepValues.shared.js';
import { MAX_VERSION_ABOUT_CHARS, MAX_VERSION_NAME_CHARS } from '../shapes/versionNote.shared.js';
import { MAX_LOOPS, MAX_STEP_MINUTES, MAX_STEP_NAME_CHARS, MAX_STEP_NOTE_CHARS, MAX_TRIES, MAX_WAIT_SECONDS, type StepLimits, type StepPolicy } from '../shapes/pipeline.shared.js';

const DONE = 'done';
export const MAX_STEPS = 24;
const MAX_SETTING = 500;
const MAX_INPUTS = 20;
const MAX_PIPELINE_NAME_CHARS = 80;
const MAX_PURPOSE_CHARS = 300;
const purposeInput = z.string().trim().max(MAX_PURPOSE_CHARS).optional().describe('One or two sentences on which tasks this pipeline is for; the lead agent reads it when it chooses a pipeline for a task');
const MAX_STEP_ID_CHARS = 40;
const MAX_STATUS_CHARS = 40;
const ID_RADIX = 36;
const STEP_ID_END = 10;
const newStepId = () => `s-${Math.random().toString(ID_RADIX).slice(2, STEP_ID_END)}`;

const stepPolicy = z.object({
  tries: z.number().int().min(1).max(MAX_TRIES).optional().describe('How many times the step is performed before its failure counts'),
  wait_seconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).optional().describe('Pause before the next try'),
  timeout_minutes: z.number().int().min(1).max(MAX_STEP_MINUTES).optional().describe('How long one try may take; only for step types that can be stopped'),
  off: z.boolean().optional().describe('Turn the step off without deleting it: tasks pass it by its line "pass"; only for steps DuckDock performs that can end with pass'),
  alone: z.boolean().optional().describe('Only one task of the project on this step at a time, for steps such as a deploy; the next waits in the queue'),
  answer_hours: z.number().int().min(1).max(MAX_ANSWER_HOURS).optional().describe('For a person\'s step: how many hours to wait for a decision before the task leaves by the outcome no_answer'),
  on_fail: z.enum(ON_FAIL).optional().describe('After the last failed try: stop for a person, go on as if the step had passed, or leave by the error outcome to a step that handles it'),
});
const MAX_TOOL_SLUG_CHARS = 80;
const MAX_STEP_TOOLS = 50;
const stepLimits = z.object({
  files: z.enum(['read']).optional().describe('The step may only read the files of the task, whatever its type allows'),
  network: z.enum(['local']).optional().describe('The step reaches only this machine; it runs isolated even when the project is not'),
  browser: z.enum(['off']).optional().describe('The step gets no browser even when its agent has one'),
  tools: z.array(z.string().max(MAX_TOOL_SLUG_CHARS)).max(MAX_STEP_TOOLS).optional().describe('Slugs of the tool servers the step may use; an empty list means none, leaving it out means all'),
  subagents: z.number().int().min(0).max(MAX_SUBAGENTS).optional().describe(`How many sub-agents one run of the step may start (the Agent tool), 0 to ${MAX_SUBAGENTS}; leaving it out takes the agent's own setting, which is 0, off, unless changed`),
});
function readLimits(type: StepType, given: z.infer<typeof stepLimits> | undefined): { limits?: StepLimits } {
  if (!given || !hasAgent(type)) return {};
  const limits: StepLimits = { ...(given.files ? { files: given.files } : {}), ...(given.network ? { network: given.network } : {}), ...(given.browser ? { browser: given.browser } : {}), ...(given.tools ? { tools: given.tools } : {}), ...(given.subagents !== undefined ? { subagents: given.subagents } : {}) };
  return Object.keys(limits).length ? { limits } : {};
}
function readPolicy(type: StepType, given: z.infer<typeof stepPolicy> | undefined): { policy?: StepPolicy } {
  if (!given || type.group) return {};
  if (byHuman(type)) return given.answer_hours ? { policy: { answer_hours: given.answer_hours } } : {};
  const policy: StepPolicy = {
    ...(given.tries && given.tries > 1 ? { tries: given.tries, ...(given.wait_seconds ? { wait_seconds: given.wait_seconds } : {}) } : {}),
    ...(given.timeout_minutes && type.timed ? { timeout_minutes: given.timeout_minutes } : {}),
    ...(given.on_fail && given.on_fail !== 'stop' ? { on_fail: given.on_fail } : {}),
    ...(given.alone ? { alone: true } : {}),
    ...(given.off && canTurnOff(type) ? { off: true } : {}),
  };
  return Object.keys(policy).length ? { policy } : {};
}

const PROBLEM: { [K in FlowProblem['kind']]: (p: Extract<FlowProblem, { kind: K }>) => string } = {
  noStart: () => m().startNotConnected,
  unreached: (p) => m().flowStepUnreached(p.step),
  noLine: (p) => m().flowNoLine(p.step, p.outcome),
  noProof: (p) => m().flowNoProof(p.author, p.step),
  endless: (p) => m().flowEndless(p.step),
};
const said = <K extends FlowProblem['kind']>(p: Extract<FlowProblem, { kind: K }>) => PROBLEM[p.kind as K](p);
const unconfirmedIn = (stages: Stage[], edges: PipelineEdge[]) => unconfirmedSteps(stages, edges).map((one) => m().flowUnconfirmed(one.step, one.command));
function draftOf(name: string, stages: Stage[], edges: PipelineEdge[]): FlowDraft {
  const nameOf = (id: string) => stages.find((s) => s.id === id)?.name ?? id;
  return { name, steps: stages.map((s) => ({ name: s.name, kind: s.kind, settings: { ...s.settings } })), edges: edges.map((e) => ({ from: nameOf(e.from), to: nameOf(e.to), on: e.on })) };
}
const connectionSetting = (stage: Stage) => stepType(stage.kind)?.settings?.find((one) => one.pick === 'service');
const connectionProblems = (stages: Stage[]) => stages.flatMap((stage) => {
  const setting = connectionSetting(stage);
  if (!setting) return [];
  const ref = stage.settings?.[setting.id]?.trim() ?? '';
  if (!ref) return [m().flowNoConnection(stage.name)];
  const asAuthor = authorService(ref);
  const known = asAuthor === undefined ? !!findConnection(ref, SHARED_ONLY) : !!serviceSpec(asAuthor);
  return known ? [] : [m().flowConnectionGone(stage.name, stage.settings?.[shownNameKey(setting.id)] || ref)];
});
const CALLED_PICKS = new Set<StepSetting['pick']>(['pipeline', 'pipelines']);
const flatStages = (stages: Stage[]): Stage[] => stages.flatMap((stage) => [stage, ...(stage.members ?? [])]);
const pipelinesCalledBy = (stage: Stage): string[] => (stepType(stage.kind)?.settings ?? []).filter((one) => CALLED_PICKS.has(one.pick)).flatMap((one) => (stage.settings?.[one.id] ?? '').split(',').map((id) => id.trim()).filter(Boolean));
const callsOf = (stages: Stage[]): string[] => flatStages(stages).flatMap(pipelinesCalledBy);
const callsSomething = (stage: Stage) => (stepType(stage.kind)?.settings ?? []).some((one) => CALLED_PICKS.has(one.pick));
export function pipelineLacks(pipeline: Pick<Pipeline, 'stages'>): string[] {
  const stages = flatStages(pipeline.stages);
  const kinds = stages.flatMap((stage) => (stepType(stage.kind) ? [] : [m().lackStepType(stage.name, stage.kind)]));
  const calls = stages.flatMap((stage) => (callsSomething(stage) && (!pipelinesCalledBy(stage).length || pipelinesCalledBy(stage).some((id) => !getPipeline(id))) ? [m().lackCalledFlow(stage.name)] : []));
  return [...kinds, ...connectionProblems(stages), ...calls];
}

export function callCircle(self: Pick<Pipeline, 'id' | 'name'>, stages: Stage[]): string[] | null {
  const seen = new Set<string>();
  const walk = (ids: string[], path: string[]): string[] | null => {
    for (const id of ids) {
      if (id === self.id) return [...path, self.name];
      if (seen.has(id)) continue;
      seen.add(id);
      const called = flowOf({ pipeline_id: id, run_id: null });
      const found = called ? walk(callsOf(called.stages), [...path, called.name]) : null;
      if (found) return found;
    }
    return null;
  };
  return walk(callsOf(stages), [self.name]);
}
function refuseCallCircle(self: Pick<Pipeline, 'id' | 'name'>, stages: Stage[]) {
  const circle = callCircle(self, stages);
  if (circle) throw new CommandError('invalid', m().flowNotReady([m().flowCallsItself(circle.join(' → '))]));
}
const ownRules = (name: string, stages: Stage[], edges: PipelineEdge[]) => [...unconfirmedIn(stages, edges), ...connectionProblems(stages), ...extensionFlowProblems(draftOf(name, stages, edges))];
function refuseBroken(name: string, stages: Stage[], edges: PipelineEdge[]) {
  const problems = flowProblems({ stages, edges });
  const all = [...problems.map(said), ...ownRules(name, stages, edges)];
  if (all.length) throw new CommandError('invalid', m().flowNotReady(all));
}

const stepExtras = { skills: z.array(z.string()).optional(), settings: z.record(z.string(), z.string()).optional(), note: z.string().trim().max(MAX_STEP_NOTE_CHARS).optional().describe('A short note for people on why the step is here'), note_shown: z.boolean().optional().describe('Show the note on the diagram in place of the step description') };
const noteOf = (s: { note?: string | undefined; note_shown?: boolean | undefined }) => (s.note ? { note: s.note, ...(s.note_shown ? { note_shown: true } : {}) } : {});
const memberInput = z.object({ name: z.string().trim().min(1).max(MAX_STEP_NAME_CHARS), type: z.string(), agent: z.string().optional(), ...stepExtras });
function groupMembers(type: StepType, i: number, made: () => Stage[]): { members?: Stage[] } {
  if (!type.group) return {};
  const members = made();
  const wrong = members.find((x) => !stepType(x.kind)?.together);
  if (wrong) throw new CommandError('invalid', m().memberNotTogether(i + 1, wrong.name, wrong.kind, stepTypes().filter((t) => t.together).map((t) => t.id).join(', ')));
  if (members.length < MIN_MEMBERS || members.length > MAX_MEMBERS) throw new CommandError('invalid', m().groupSize(i + 1, MIN_MEMBERS, MAX_MEMBERS));
  if (new Set(members.map((x) => x.name)).size !== members.length) throw new CommandError('invalid', m().stepNamesUnique);
  return { members };
}
const hasAgent = (type: StepType) => byAgent(type) && !type.group;
const rulesOf = z.object({ policy: stepPolicy.optional(), limits: stepLimits.optional() });
function stepRules(type: StepType, step: object) {
  const { policy, limits } = rulesOf.parse(step);
  return { ...readPolicy(type, policy), ...readLimits(type, limits) };
}

const stepInput = memberInput.extend({
  members: z.array(memberInput).optional(),
  status: z.string().optional(),
  policy: stepPolicy.optional(),
  limits: stepLimits.optional(),
  next: z.record(z.string(), z.string()).optional(),
});
type StepInput = z.infer<typeof stepInput>;

export const describeStepTypes = () => stepTypes().map((t) => `${t.id}: performed by ${t.performer}${t.readOnly ? ' (read-only)' : ''}; outcomes: ${t.outcomes.map((o) => `${o.id} → ${o.to}${o.rework ? ' (counts as a rework round)' : ''}`).join(', ')}${t.settings?.length ? `; settings: ${t.settings.map((x) => `${x.id}${x.required ? ' (required)' : ''}`).join(', ')}` : ''}`).join('\n');

export function describePipeline(p: Pipeline): string {
  const agents = new Map(listAgents().map((a) => [a.id, a.name]));
  const name = (id: string) => (id === END ? DONE : p.stages.find((s) => s.id === id)?.name ?? id);
  const lines = p.stages.map((s, i) => {
    const out = p.edges.filter((e) => e.from === s.id).map((e) => `${e.on} → ${name(e.to)}`).join(', ');
    return `  ${i + 1}. ${s.name} (${s.kind}${s.members ? `: ${s.members.map((x) => `${x.name} [${x.kind}${x.agent_id ? `, agent ${agents.get(x.agent_id) ?? x.agent_id}` : ''}]`).join(' + ')}` : ''}${s.agent_id ? `, agent ${agents.get(s.agent_id) ?? s.agent_id}` : ''}${s.status ? `, status ${s.status}` : ''}${s.policy ? `, policy ${JSON.stringify(s.policy)}` : ''}): ${out || 'no way out: the task waits for the operator'}`;
  });
  return `${p.name} [${p.id}] rework rounds ≤ ${p.max_loops}${p.purpose ? `\n  for: ${p.purpose}` : ''}\n${lines.join('\n')}`;
}

function readSettings(type: StepType, given: Record<string, string> | undefined, i: number): Record<string, string> {
  const settings: Record<string, string> = {};
  for (const field of type.settings ?? []) {
    const value = given?.[field.id]?.trim();
    if (value && field.choices && !field.choices.includes(value)) throw new CommandError('invalid', m().stepSettingChoice(i + 1, field.id, field.choices.join(', ')));
    if (value) settings[field.id] = value.slice(0, MAX_SETTING);
    else if (field.required) throw new CommandError('invalid', m().stepSettingMissing(i + 1, field.id));
    const shown = field.pick === 'service' || field.pick === 'pipeline' ? given?.[shownNameKey(field.id)]?.trim() : '';
    if (value && shown) settings[shownNameKey(field.id)] = shown.slice(0, MAX_SETTING);
  }
  const inputs = type.inputs;
  const free = inputs ? Object.entries(given ?? {}).filter(([key, value]) => key.startsWith(inputs) && value.trim()).slice(0, MAX_INPUTS) : [];
  for (const [key, value] of free) settings[key] = value.trim().slice(0, MAX_SETTING);
  return settings;
}

function statusOf(asked: string | undefined, i: number, projectId: string | undefined) {
  if (!asked) return undefined;
  const project = projectId ? getProject(projectId) : undefined;
  const statuses = project ? projectStatuses(project) : [];
  const status = statuses.find((x) => x.id === asked || x.name === asked);
  if (!status) throw new CommandError('invalid', m().unknownStatus(i + 1, asked, statuses.map((x) => x.name).join(', ')));
  return status;
}

function toStage(s: StepInput | z.infer<typeof memberInput>, i: number, projectId: string | undefined, keep: Stage | undefined): Stage {
  const type = stepType(s.type);
  if (!type) throw new CommandError('invalid', m().unknownStepType(i + 1, s.type, stepTypes().map((t) => t.id).join(', ')));
  const agents = listAgents();
  const agent = hasAgent(type) ? agents.find((a) => a.id === s.agent || a.name === s.agent) : undefined;
  if (hasAgent(type) && !agent) throw new CommandError('invalid', m().stepNeedsAgent(i + 1, s.agent ?? '', agents.map((a) => a.name).join(', ')));
  const settings = readSettings(type, s.settings, i);
  const status = statusOf('status' in s ? s.status : undefined, i, projectId);
  const members = groupMembers(type, i, () => ('members' in s ? s.members ?? [] : []).map((x) => toStage(x, i, projectId, keep?.members?.find((k) => k.name === x.name))));
  return { id: keep?.id ?? newStepId(), name: s.name, kind: type.id, agent_id: agent?.id ?? '', ...(s.skills?.length ? { skills: s.skills } : {}), ...(status ? { status: status.id } : {}), ...(Object.keys(settings).length ? { settings } : {}), ...noteOf(s), ...stepRules(type, s), ...members };
}

export function toEdges(steps: Pick<StepInput, 'next'>[], stages: Stage[]): PipelineEdge[] {
  const byName = new Map(stages.map((s) => [s.name, s.id]));
  const first = stages[0];
  const edges: PipelineEdge[] = first ? [{ from: START, to: first.id, on: PASS }] : [];
  stages.forEach((stage, i) => {
    for (const outcome of outcomesOf(stepType(stage.kind)?.outcomes, stage)) {
      const named = steps[i]?.next?.[outcome.id];
      const to = named === undefined ? chainTarget(stages, i, outcome) : named === DONE ? END : byName.get(named);
      if (named !== undefined && !to) throw new CommandError('invalid', m().unknownNextStep(i + 1, named));
      if (to && to !== stage.id) edges.push({ from: stage.id, to, on: outcome.id });
    }
  });
  return edges;
}

const TRIED_KINDS = [STEP.request, STEP.service] as const;
export const pipelineTryStep = define({
  name: 'pipeline.try_step',
  effect: 'write',
  description: 'Try one step of the kind request or service right now, without a task going through a pipeline: DuckDock sends what the step would send and returns the answer of the service. The action is real: a message is posted, a workflow is started. Give task_id to fill the task fields in from that task; without it they are left empty.',
  input: z.object({ type: z.enum(TRIED_KINDS), name: z.string().trim().max(MAX_STEP_NAME_CHARS).default(''), settings: z.record(z.string(), z.string()), task_id: z.string().optional() }),
  run: async ({ type, name, settings, task_id }, actor) => {
    const task = task_id ? getTask(task_id) ?? null : null;
    if (task_id && !task) throw new CommandError('not_found', m().taskNotFound);
    const tried = await triedStep(type, { name, settings }, task, viewerOf(actor));
    if (isHeld(tried)) throw new CommandError('invalid', tried.text);
    return tried;
  },
});

const MAX_PREVIEW_TEXTS = 40;
const MAX_PREVIEW_CHARS = 20_000;
export const pipelinePreviewText = define({
  name: 'pipeline.preview_text',
  effect: 'read',
  description: 'Show what step texts with {{…}} values become for one task, the same way a running step fills them: give the texts by key and the task id; each comes back filled. Values a task does not have yet come back empty.',
  input: z.object({ task_id: z.string(), texts: z.record(z.string(), z.string().max(MAX_PREVIEW_CHARS)).refine((texts) => Object.keys(texts).length <= MAX_PREVIEW_TEXTS, { message: 'too many texts' }) }),
  run: ({ task_id, texts }): Record<string, string> => {
    const task = getTask(task_id);
    if (!task) throw new CommandError('not_found', m().taskNotFound);
    return Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, withTask(text, task)]));
  },
});

const ANSWERS_READ = 200;
export const pipelineStepAnswers = define({
  name: 'pipeline.step_answers',
  effect: 'read',
  description: 'The fields a later step can take from earlier steps of a pipeline: for every step that a service answered in a past run, the paths inside its latest answer, each with a sample value. A path is used as {{step.Step name.path}}.',
  input: z.object({ id: z.string() }),
  run: ({ id }): { steps: StepAnswer[] } => {
    const latest = new Map<string, StepAnswer>();
    for (const step of flowStore.answered(id, ANSWERS_READ)) {
      if (latest.has(step.name)) continue;
      const fields = storedFields(step.output);
      if (fields.length) latest.set(step.name, { name: step.name, fields });
    }
    return { steps: [...latest.values()] };
  },
});


const startForm = z.record(z.string(), z.unknown()).nullable().optional()
  .refine((form) => !form || fieldsOf(form, 'en').length > 0, { message: 'inputs is a JSON Schema of type object with properties' })
  .describe('The start form of the pipeline: a JSON Schema object (type "object", properties, required). A field of format "file" takes a file; x-duckdock-widget "long" is a long text; x-duckdock-words.ru gives the Russian title and description. New tasks on the pipeline are created with its values. null removes the form.');

const savedFlowInput = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(MAX_PIPELINE_NAME_CHARS),
  purpose: purposeInput,
  max_loops: z.number().int().min(0).max(MAX_LOOPS).optional(),
  project_id: z.string().optional(),
  steps: z.array(stepInput).min(1).max(MAX_STEPS),
  inputs: startForm,
});
type SavedFlowInput = z.infer<typeof savedFlowInput>;

function flowOfInput({ id, name, project_id, steps }: SavedFlowInput) {
  const old = id ? getPipeline(id) : undefined;
  if (id && !old) throw new CommandError('not_found', m().noSuchPipeline);
  const names = new Set(steps.map((s) => s.name));
  if (names.size !== steps.length) throw new CommandError('invalid', m().stepNamesUnique);
  const stages = steps.map((s, i) => toStage(s, i, project_id, old?.stages.find((x) => x.name === s.name)));
  const edges = toEdges(steps, stages);
  refuseEndlessLoop(stages, edges);
  if (old) refuseCallCircle(old, stages);
  const unconfirmed = ownRules(name, stages, edges);
  if (unconfirmed.length) throw new CommandError('invalid', m().flowNotReady(unconfirmed));
  return { old, stages, edges };
}

function proposedFlow(input: SavedFlowInput): Pipeline {
  const { old, stages, edges } = flowOfInput(input);
  const base: Pipeline = old ?? { id: '', name: input.name, purpose: '', stages: [], edges: [], max_loops: input.max_loops ?? 0, created: Date.now(), layout: noLayout(), published_id: null, inputs: null };
  return { ...base, name: input.name, purpose: input.purpose ?? base.purpose, stages, edges, layout: noLayout(), ...(input.max_loops !== undefined ? { max_loops: input.max_loops } : {}) };
}

export const pipelineSave = define({
  name: 'pipeline.save',
  effect: 'write',
  lead: 'draft',
  form: (input) => ({ place: { view: 'pipelines', item: input.id ?? NEW_ITEM }, shows: proposedFlow(input) }),
  description: 'Create a pipeline, or replace the steps of an existing one (pass id). Steps are given in order; each has a type from the step types, an agent when an agent performs it, optionally the project status tasks are shown in at the step, and optionally `next`: where an outcome leads, by step name ("done" ends the route). A step of type group runs its `members` (two to six steps that do not change files, each with a name, a type and an agent when an agent performs it) at the same time and waits for all of them: it passes when every member passed, and returns the work once with all their remarks together when any of them did. Outcomes left out follow the order: pass goes to the next step, a returning outcome goes back to the nearest step that changes code.',
  input: savedFlowInput,
  run: (input, actor) => {
    const { name, purpose, max_loops, inputs } = input;
    const { old, stages, edges } = flowOfInput(input);
    const form = inputs !== undefined ? { inputs } : {};
    const saved = old ? (updatePipeline(old.id, { name, purpose, stages, edges, layout: noLayout(), ...form, ...(max_loops !== undefined ? { max_loops } : {}) }), old) : createPipeline({ name, purpose, stages, edges, ...form, ...(max_loops !== undefined ? { max_loops } : {}) });
    publishFlow(saved.id, actorName(actor));
    const flow = getPipeline(saved.id) ?? saved;
    announce({ type: 'flow_edit', by: actorName(actor), pipeline: flow, was: old ?? null });
    return flow;
  },
});


const graphMember = z.object({
  id: z.string().min(1).max(MAX_STEP_ID_CHARS).optional(), name: z.string().trim().max(MAX_STEP_NAME_CHARS).optional(), kind: z.string(), agent_id: z.string().optional(),
  ...stepExtras,
});
export const graphStage = graphMember.extend({ status: z.string().max(MAX_STATUS_CHARS).optional(), policy: stepPolicy.optional(), limits: stepLimits.optional(), members: z.array(graphMember).optional() });
export const graphEdge = z.object({ from: z.string(), to: z.string(), on: z.string().default(PASS) });

function graphToStage(s: z.infer<typeof graphStage> | z.infer<typeof graphMember>, i: number): Stage {
  const type = stepType(s.kind);
  if (!type) throw new CommandError('invalid', m().unknownStepType(i + 1, s.kind, stepTypes().map((t) => t.id).join(', ')));
  const byAgent = hasAgent(type);
  if (byAgent && !listAgents().some((a) => a.id === s.agent_id)) throw new CommandError('invalid', m().stepNeedsAgent(i + 1, s.agent_id ?? '', listAgents().map((a) => a.name).join(', ')));
  const settings = readSettings(type, s.settings, i);
  const skills = skillNames(s.skills);
  const status = 'status' in s ? s.status : undefined;
  const members = groupMembers(type, i, () => ('members' in s ? s.members ?? [] : []).map((x) => graphToStage(x, i)));
  return { id: s.id ?? newStepId(), name: s.name || m().stageDefault, kind: type.id, agent_id: byAgent ? s.agent_id ?? '' : '', ...(skills.length ? { skills } : {}), ...(status ? { status } : {}), ...(Object.keys(settings).length ? { settings } : {}), ...noteOf(s), ...stepRules(type, s), ...members };
}

function refuseEndlessLoop(stages: Stage[], edges: PipelineEdge[]) {
  const counted = (e: PipelineEdge) => { const type = stepType(stages.find((s) => s.id === e.from)?.kind ?? ''); return byHuman(type) || type?.outcomes.find((o) => o.id === e.on)?.rework === true; };
  const next = (id: string) => edges.filter((e) => e.from === id && !counted(e)).map((e) => e.to);
  const done = new Set<string>();
  const walk = (id: string, path: string[]): string | null => {
    if (path.includes(id)) return id;
    if (done.has(id)) return null;
    for (const to of next(id)) { const found = walk(to, [...path, id]); if (found) return found; }
    done.add(id);
    return null;
  };
  for (const stage of stages) {
    const at = walk(stage.id, []);
    if (at) throw new CommandError('invalid', m().endlessLoop(stages.find((s) => s.id === at)?.name ?? at));
  }
}

function graphToEdges(raw: z.infer<typeof graphEdge>[], stages: Stage[]): PipelineEdge[] {
  const byId = new Map(stages.map((s) => [s.id, s]));
  const kinds = new Map(stages.map((s) => [s.id, s.kind]));
  const seen = new Set<string>();
  return raw.filter((e) => {
    const from = byId.get(e.from);
    const okFrom = e.from === START ? e.on === PASS : !!from && outcomesOf(stepType(from.kind)?.outcomes, from).some((o) => o.id === e.on);
    const okTo = e.to === END || kinds.has(e.to);
    const key = `${e.from}:${e.on}`;
    if (!okFrom || !okTo || e.from === e.to || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const firstPublish = (old: Pipeline | undefined, name: string | undefined) => (old ? null : { name: name ?? '' });
export function drawn(rawStages: z.infer<typeof graphStage>[], rawEdges: z.infer<typeof graphEdge>[] | undefined, published: { name: string } | null): { stages: Stage[]; edges: PipelineEdge[] } {
  const stages = rawStages.map(graphToStage);
  const edges = rawEdges ? graphToEdges(rawEdges, stages) : chainEdges(stages);
  refuseEndlessLoop(stages, edges);
  if (published && stages.length) refuseBroken(published.name, stages, edges);
  return { stages, edges };
}

type Drawn = { stages?: Stage[]; edges?: PipelineEdge[] };
function checkedLayout(layout: PipelineLayout | undefined, old: Pipeline | undefined, graph: Drawn): { layout?: PipelineLayout; pins?: StepPins } {
  const placed = layout ?? (old && graph.stages ? old.layout : undefined);
  const steps = new Set(graph.stages?.map((s) => s.id));
  const pins = old?.pins && graph.stages ? { pins: Object.fromEntries(Object.entries(old.pins).filter(([id]) => steps.has(id))) } : {};
  return { ...pins, ...(placed ? { layout: groupsChecked(placed, graph.stages ?? old?.stages ?? [], graph.edges ?? old?.edges ?? []) } : {}) };
}

export const pipelineGraphSave = define({
  name: 'pipeline.graph',
  lead: 'draft',
  effect: 'write',
  description: 'Create a pipeline, or change the draft of one (pass id), from its graph: stages, edges by outcome and the layout of nodes. A new pipeline is published at once; a change to one waits for pipeline.publish.',
  input: z.object({
    id: z.string().optional(), name: z.string().trim().max(MAX_PIPELINE_NAME_CHARS).optional(), purpose: purposeInput, max_loops: z.number().int().min(0).max(MAX_LOOPS).optional(),
    stages: z.array(graphStage).max(MAX_STEPS).optional(), edges: z.array(graphEdge).optional(), layout: storedLayout.optional().describe('Where each step stands on the canvas, {x, y} by step id in steps; the bends of the lines in bends: by line id ("<from step id>:<outcome>"), the alternating x and y of the line\'s segments, omit bends to draw lines straight; and sticky notes for people in notes: by note id, {x, y, w, h, text, color}, the text in Markdown and the color one of yellow, orange, red, green, blue, purple, gray; and frames around adjacent steps in groups: by group id, {name, description, steps} with step ids, by the rules of pipeline.group'),
    failure_flow: z.string().nullable().optional().describe('Id of the flow a new task is put on when a task of this flow fails; null for none'),
    inputs: startForm,
  }),
  run: ({ id, name, purpose, max_loops, stages: rawStages, edges: rawEdges, layout, failure_flow, inputs }, actor) => {
    const old = id ? getPipeline(id) : undefined;
    if (id && !old) throw new CommandError('not_found', m().noSuchPipeline);
    if (!old && !name) throw new CommandError('invalid', m().pipelineNameRequired);
    const graph: Drawn = rawStages ? drawn(rawStages, rawEdges, firstPublish(old, name)) : {};
    if (failure_flow && (failure_flow === id || !getPipeline(failure_flow))) throw new CommandError('invalid', m().failureFlowMissing);
    const checked = checkedLayout(layout, old, graph);
    const fields = { ...(name ? { name } : {}), ...(purpose !== undefined ? { purpose } : {}), ...graph, ...checked, ...(max_loops !== undefined ? { max_loops } : {}), ...(failure_flow !== undefined ? { failure_flow_id: failure_flow } : {}), ...(inputs !== undefined ? { inputs } : {}) };
    if (old) { updatePipeline(old.id, fields); return getPipeline(old.id) ?? old; }
    const made = createPipeline({ name: name ?? '', stages: [], edges: [], ...fields });
    publishFlow(made.id, actorName(actor));
    return getPipeline(made.id) ?? made;
  },
});

export const pipelinePublish = define({
  name: 'pipeline.publish',
  effect: 'write',
  description: 'Publish the draft of a pipeline as its next version. New tasks take it; tasks already on their way finish on the version they started with. Give the version a short name and say what changed, so people reading the history know why it exists.',
  input: z.object({
    id: z.string(),
    name: z.string().trim().max(MAX_VERSION_NAME_CHARS).optional().describe('A short name of the version, one line, such as "Review before merge"'),
    note: z.string().trim().max(MAX_VERSION_ABOUT_CHARS).optional().describe('What changed against the running version, for the history'),
  }),
  run: ({ id, name, note }, actor) => {
    const p = getPipeline(id);
    if (!p) throw new CommandError('not_found', m().noSuchPipeline);
    if (!p.stages.length) throw new CommandError('invalid', m().pipelineEmpty);
    refuseBroken(p.name, p.stages, p.edges);
    refuseCallCircle(p, p.stages);
    const v = publishFlow(id, actorName(actor), { name: name ?? '', note: note ?? '' });
    return { id, version: v?.n ?? 0 };
  },
});

export const pipelineVersions = define({
  name: 'pipeline.versions',
  effect: 'read',
  description: 'The published versions of a pipeline, newest first: number, name, what changed, who published it, when, and which one is in force.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    const p = getPipeline(id);
    if (!p) throw new CommandError('not_found', m().noSuchPipeline);
    return flowStore.versionsOf(id).map((v) => ({ id: v.id, n: v.n, name: v.name, about: v.note, author: v.author, created: v.created, published: v.id === p.published_id }));
  },
});

export const pipelineRestore = define({
  name: 'pipeline.restore',
  effect: 'write',
  description: 'Copy a version of a pipeline into its draft. Nothing changes for tasks until the draft is published.',
  input: z.object({ id: z.string(), version: z.string() }),
  run: ({ id, version }) => {
    if (!restoreFlow(id, version)) throw new CommandError('not_found', m().noSuchVersion);
    const p = getPipeline(id);
    if (!p) throw new CommandError('not_found', m().noSuchPipeline);
    return p;
  },
});

export const pipelineDelete = define({
  name: 'pipeline.delete',
  effect: 'destructive',
  description: 'Delete a pipeline. Refused while tasks that are not done go through it.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    if (!getPipeline(id)) throw new CommandError('not_found', m().noSuchPipeline);
    const used = listTasks().filter((t) => t.pipeline_id === id && t.status !== 'done').length;
    if (used) throw new CommandError('conflict', m().pipelineHasTasks(used));
    deletePipeline(id);
    return { deleted: id };
  },
});

export const projectPipelineSet = define({
  name: 'project.pipeline',
  lead: 'draft',
  effect: 'write',
  description: 'Set the default pipeline of a project by id or name; null leaves the project without one.',
  input: z.object({ project_id: z.string(), pipeline: z.string().nullable() }),
  run: ({ project_id, pipeline }) => {
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    const found = pipeline === null ? null : listPipelines().find((p) => p.id === pipeline || p.name === pipeline);
    if (found === undefined) throw new CommandError('not_found', m().noSuchPipeline);
    updateProject(project_id, { pipeline_id: found?.id ?? null });
    return found;
  },
});
