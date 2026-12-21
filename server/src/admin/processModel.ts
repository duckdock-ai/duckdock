import { z } from 'zod';
import { INTERNET } from '../agents/internet.shared.js';
import { MAX_SUBAGENTS } from '../agents/subagents.shared.js';
import { PLACE_IDLE_MINUTES } from '../db/schema/places.js';
import { RULE_EFFECTS, RULE_PLACES } from '../db/schema/permissions.js';
import { PROPERTY_TYPES } from '../fields/propertyTypes.shared.js';
import { EFFORT_LEVELS } from '../platform/effort.shared.js';
import { namedCommands } from '../projects/namedCommands.js';
import { projectGateShape } from '../projects/projectGate.js';
import { riskPathsShape } from '../projects/riskPaths.js';
import { COMBINE, OPERATORS } from '../shapes/condition.shared.js';
import { ISOLATION } from '../shapes/isolation.shared.js';
import { PERMISSION_TEMPLATES } from '../shapes/permissionTemplates.shared.js';
import { stepLimits, stepPolicy } from '../flows/stepRules.js';
import { STATUS_COLORS, TASK_STATES } from '../shapes/taskStates.shared.js';
import { stableJson } from '../shapes/stableJson.shared.js';

export const PERMISSION_SCOPES = ['project', 'step', 'agent'] as const;

const name = (what: string) => z.string().trim().min(1).describe(what);
const nameRef = (what: string) => z.string().trim().min(1).describe(what);

export const stepShape = z.object({
  name: name('The name of the step, unique within its pipeline; other steps lead to it by this name'),
  type: z.string().describe('The step type, by its id: work, review, check, human, command, merge, push, pull, join, take, or a type a plugin adds'),
  agent: nameRef('The agent that performs the step, by name, or $task for the agent chosen for the task; only for steps an agent performs').optional(),
  skills: z.array(z.string()).describe('Skills the agent gets for this step, by name').optional(),
  settings: z.record(z.string(), z.string()).describe('The settings the step type declares, as text; a setting that names a pipeline holds pipeline names separated by commas, one that names a service connection holds the connection name').optional(),
  note: z.string().describe('A short note for people on why the step is here').optional(),
  note_shown: z.boolean().describe('Show the note on the diagram in place of the step description').optional(),
  place: nameRef('The execution place the step runs in, by name; leave it out for the place of its agent or project').optional(),
  status: nameRef('The project status, by name, that tasks are shown in while they stand on this step').optional(),
  policy: stepPolicy.strict().describe('Tries, pauses, time limit and what follows the last failed try').optional(),
  limits: stepLimits.strict().describe('What the step may reach, narrower than its agent; a step never widens it').optional(),
  next: z.record(z.string(), z.union([z.string(), z.array(z.string()).min(1)])).describe('Where each outcome leads: a step name, done for the end, or a list of step names that run at the same time; in a base, point:<name> for the steps a layer fills in; in a layer\'s steps, exit:<name> for a way back the base declares').optional(),
  when: nameRef('In a base: the switch parameter, by name, that turns the step on; off, tasks pass it as if it were turned off').optional(),
}).strict();

const pipelineShape = z.object({
  name: name('The name of the pipeline; steps, properties and the project name it by this'),
  purpose: z.string().default('').describe('Which tasks the pipeline is for; the lead agent reads it when it chooses a pipeline'),
  max_loops: z.number().int().min(0).describe('How many rounds of rework a task may make before it waits for a person').optional(),
  failure_flow: nameRef('The pipeline a new task is put on when a task of this one fails, by name').nullable().default(null),
  inputs: z.record(z.string(), z.unknown()).nullable().default(null).describe('The start form: a JSON Schema of type object whose values a new task on the pipeline is created with'),
  steps: z.array(stepShape).min(1).describe('The steps in order; the first one is where a task enters'),
}).strict();

const projectShape = z.object({
  slots: z.number().int().min(1).describe('How many agents of the project work at once').optional(),
  archive_days: z.number().int().min(0).describe('How many days finished tasks stay on the board; 0 keeps them').optional(),
  check_command: z.string().describe('The project check command, run by check steps').optional(),
  prepare_command: z.string().describe('Run once in the fresh working copy of every task before its first agent').optional(),
  isolation: z.enum(ISOLATION).describe('on: an agent\'s shell may write only inside its task and reach only the allowed hosts').optional(),
  agents_start: z.enum(ISOLATION).describe('on: subtasks an agent proposes start at once within slots and budgets').optional(),
  hosts: z.array(z.string()).describe('The hosts the shell of an isolated agent may reach; the whole list').optional(),
  carried: z.array(z.string()).describe('Paths git ignores that are copied into the working copy of every task').optional(),
  commands: namedCommands.describe('Named commands a person starts with one click; the whole list').optional(),
  gate: projectGateShape.strict().describe('The acceptance criteria of tasks without a pipeline').optional(),
  risk_paths: riskPathsShape.describe('Sensitive places of the project that raise the risk of a task touching them; the whole list').optional(),
  task_budget_tokens: z.number().int().min(0).describe('Weighted token limit per task; 0 for none').optional(),
  daily_budget_tokens: z.number().int().min(0).describe('Weighted token limit per day; 0 for none').optional(),
  weekly_budget_tokens: z.number().int().min(0).describe('Weighted token limit per seven days; 0 for none').optional(),
  place: nameRef('Where the agents and steps of the project run, by place name; null for this machine').nullable().optional(),
  pipeline: nameRef('The default pipeline of new tasks, by name; null for none').nullable().optional(),
  permission_template: z.enum(PERMISSION_TEMPLATES).describe('The preset of permission rules: read (agents only read), ask (commands but reading go through a person), auto (work, pages and web search run without asking; risky actions ask) or full (fewer questions, any host)').optional(),
}).strict();

const statusShape = z.object({
  id: z.string().describe('A stable id; tasks keep their status by it. Left out, one is made from the name').optional(),
  name: name('The name of the board column'),
  color: z.string().refine((color) => STATUS_COLORS.includes(color), { message: `one of ${STATUS_COLORS.join(', ')}` }).describe(`The colour: ${STATUS_COLORS.join(', ')}`).optional(),
  state: z.enum(TASK_STATES).describe('The engine state the status stands for'),
}).strict();

const propertyShape = z.object({
  id: z.string().describe('A stable id; task values are kept by it').optional(),
  name: name('The name of the property'),
  type: z.enum(PROPERTY_TYPES).describe('The kind of value'),
  options: z.array(z.object({
    id: z.string().optional(), name: name('The name of the option'), color: z.string().optional(),
    flow: nameRef('A pipeline, by name, that a task with this option goes through').optional(),
  }).strict()).describe('The choices of a select property').optional(),
}).strict();

const ruleShape = z.object({
  name: name('The name of the rule; rules are matched by name on import'),
  event: z.string().describe('The task event the rule listens to, one of rule.events'),
  checks: z.array(z.object({ left: z.string(), operator: z.enum(OPERATORS), right: z.string() }).strict()).default([]).describe('Conditions over the values of the task and the event'),
  combine: z.enum(COMBINE).default('all').describe('Whether all conditions or any of them must hold'),
  command: z.string().describe('The command the rule runs, one of rule.commands'),
  input: z.record(z.string(), z.string()).default({}).describe('The input of the command; values may hold {{…}} values'),
  decides: z.boolean().default(false).describe('Whether the rule may run a command that decides for a person'),
  off: z.boolean().default(false).describe('A rule that is kept but does not run'),
}).strict();

export const permissionShape = z.object({
  kind: z.string().describe('What the rule is about: command, tool, host, edit, app, or a kind a plugin adds'),
  pattern: z.string().trim().min(1).describe('What it matches, in the form of its kind'),
  effect: z.enum(RULE_EFFECTS).describe('allow, ask or deny; deny anywhere wins, then ask, then allow'),
  place: z.enum(RULE_PLACES).default('any').describe('Where it applies: any, inside the isolated box, or outside'),
  match: z.unknown().describe('A finer match, in the form of its kind').optional(),
  scope: z.enum(PERMISSION_SCOPES).describe('The project, one step of a pipeline, or one agent'),
  pipeline: nameRef('For scope step: the pipeline, by name').optional(),
  step: nameRef('For scope step: the step, by name').optional(),
  agent: nameRef('For scope agent: the agent, by name').optional(),
  note: z.string().default('').describe('A note for people'),
  risk: z.string().default('').describe('The line shown with the question or the refusal'),
  remember: z.boolean().default(true).describe('Whether an answer to an ask may be remembered'),
}).strict();

const placeShape = z.object({
  name: name('The name of the place; projects, agents and steps name it'),
  kind: z.string().describe('The kind of place, such as docker'),
  settings: z.record(z.string(), z.unknown()).default({}).describe('The settings of its kind; never a secret'),
  idle_minutes: z.number().int().min(1).default(PLACE_IDLE_MINUTES).describe('Minutes an idle place is kept'),
}).strict();

export const agentShape = z.object({
  name: name('The name of the agent; pipelines name it'),
  about: z.string().describe('When to give it work; the lead agent picks an agent by this').optional(),
  role: z.string().describe('A free label').optional(),
  runtime: z.string().describe('The runtime the agent runs on').optional(),
  model: z.string().describe('The model').optional(),
  effort: z.enum(['', ...EFFORT_LEVELS]).describe('How hard it thinks; empty leaves it to the model').optional(),
  read_only: z.boolean().describe('It may read and run but never change the project files').optional(),
  browser: z.boolean().describe('Whether it gets a browser').optional(),
  internet: z.enum(INTERNET).describe('open: it may reach the internet; off: only this machine').optional(),
  subagents: z.number().int().min(0).max(MAX_SUBAGENTS).describe('How many sub-agents one run may start').optional(),
  skills: z.array(z.string()).describe('The skills it always has, by name').optional(),
  max_turns: z.number().int().min(1).describe('How many turns one run may take').optional(),
  preset: z.enum(PERMISSION_TEMPLATES).describe('Its own permission preset in every project (read, ask, auto or full); left out, it follows each project').optional(),
  look: z.string().describe('How its duck looks').optional(),
  connection: nameRef('The model connection it runs through, by name; null for the first connection of its runtime').nullable().optional(),
  place: nameRef('Where it works, by place name; null for this machine').nullable().optional(),
  prompt: z.string().default('').describe('The instructions it works by'),
}).strict();

export const processBodyShape = z.object({
  project: projectShape.default({}).describe('The settings of the project; a setting left out is not changed'),
  statuses: z.array(statusShape).describe('The statuses, in board order; the whole list').optional(),
  properties: z.array(propertyShape).describe('The task properties of the project; the whole list').optional(),
  pipelines: z.array(pipelineShape).default([]).describe('The pipelines the project uses'),
  places: z.array(placeShape).default([]).describe('The execution places the project, its agents or its steps name'),
  rule_sets: z.array(z.string()).describe('The rule sets applied to the project, by shipped key or name; the whole list').optional(),
  rules: z.array(ruleShape).describe('The project\'s own rules; the whole list').optional(),
  permissions: z.array(permissionShape).describe('The permission rules of the project, its steps and its agents; the whole list').optional(),
}).strict();

const aboutShape = z.string().describe('What the parameter is for, for the people who fill it').optional();
export const PARAM_SWITCH = ['on', 'off'] as const;
const paramShape = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), default: z.string().describe('The value without a layer').optional(), about: aboutShape }).strict(),
  z.object({ type: z.literal('switch'), default: z.enum(PARAM_SWITCH).describe('The value without a layer').optional(), about: aboutShape }).strict(),
  z.object({
    type: z.literal('steps'),
    pipeline: nameRef('The pipeline of the base, by name, whose step leads to point:<name>'),
    default: nameRef('Where point:<name> leads without a layer: done or a step of that pipeline').optional(),
    exits: z.record(z.string(), z.string()).describe('The ways back a layer\'s steps may take, as exit:<name>, each to a step of that pipeline, by name').optional(),
    about: aboutShape,
  }).strict(),
]).describe('text: a string put in place of {{params.<name>}}; switch: on or off, put in place of {{params.<name>}} or named by when; steps: the steps a layer puts at point:<name>');

export const baseFields = {
  contract: z.string().describe('The version of what a layer may hold on to: the parameters, points and names; a file with params must have it').optional(),
  params: z.record(z.string(), paramShape).describe('What a layer may fill in, by name').optional(),
};

const extendsShape = z.union([
  z.string().describe('<from>@<range>, or only <from>'),
  z.object({
    from: z.string().describe('A folder relative to the layer\'s folder, or the project\'s own repository as github:<owner>/<repo> or its address'),
    dir: z.string().describe('The folder inside the repository that holds .duckdock').optional(),
    range: z.string().describe('The contract versions of the base this layer takes, as a semver range').optional(),
  }).strict(),
]).describe('The base this file is a layer of');

export const layerBodyShape = z.object({
  extends: extendsShape,
  params: z.record(z.string(), z.union([z.string(), z.array(stepShape).min(1)])).describe('The values of the base\'s parameters: text, on or off, or the steps of a point').optional(),
  pipelines: z.array(pipelineShape).default([]).describe('The pipelines the layer adds'),
  permissions: z.array(permissionShape).describe('The deny and ask rules the layer adds').optional(),
}).strict();

export type ProcessStep = z.infer<typeof stepShape>;
export type ProcessPipeline = z.infer<typeof pipelineShape>;
export type ProcessProject = z.infer<typeof projectShape>;
export type ProcessStatus = z.infer<typeof statusShape>;
export type ProcessRule = z.infer<typeof ruleShape>;
export type ProcessPermission = z.infer<typeof permissionShape>;
export type ProcessPlace = z.infer<typeof placeShape>;
export type ProcessAgent = z.infer<typeof agentShape>;
export type ProcessBody = z.infer<typeof processBodyShape>;
export type ProcessModel = ProcessBody & { agents: ProcessAgent[] };
export type ProcessParam = z.infer<typeof paramShape>;
export type ProcessExtends = z.infer<typeof extendsShape>;
export interface BaseModel extends ProcessModel { contract?: string; params?: Record<string, ProcessParam> }
export interface LayerModel { extends: ProcessExtends; params: Record<string, string | ProcessStep[]>; pipelines: ProcessPipeline[]; permissions: ProcessPermission[]; agents: ProcessAgent[] }
export type ProcessRead = { kind: 'base'; base: BaseModel } | { kind: 'layer'; layer: LayerModel };
export const permissionKey = (one: ProcessPermission) => stableJson({ scope: one.scope, pipeline: one.pipeline, step: one.step, agent: one.agent, kind: one.kind, pattern: one.pattern, place: one.place });
