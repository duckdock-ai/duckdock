import { reach } from './reach.js';
import { byHuman } from '../shapes/performers.shared.js';
import { z } from 'zod';
import { announce, queueChanged } from '../platform/lifecycle.js';
import { flowOf, runEnds, taskRuns } from '../flows/flow.js';
import { checkedValues } from '../platform/fieldCheck.js';
import { COMMENT } from '../shapes/taskComments.shared.js';
import { forgetInputFiles, knownFiles } from '../fields/inputFiles.js';
import { stepType } from '../flows/steps.js';
import { changeProps, flowOfType, projectProperties, taskProps, type TaskProps } from '../fields/properties.js';
import { setPluginFields, splitProps } from '../fields/taskExtensions.js';
import { taskChangeAllowed } from '../flows/extensionPoints.js';
import { CommandError, actorName, define, personOf, run } from '../platform/command.js';
import { projectUpdate } from '../projects/projectCommands.js';
import { STATUSES, addChat, addEvent, noteReport, taskReport, transaction, createTask, deleteTask, taskNeeds, storyTasks, TASK_KINDS, type Criterion, getAgent, getMemory, getPipeline, getProject, getTask, listAgents, listPipelines, movedBy, setTask, type Agent, type Pipeline, type Project, type Status, type Task, listTasks, listProjects } from '../db.js';
import { steer, stopRun } from '../flows/agentRun.js';
import { expireSnapshots, listSnapshots, removeWorktree, restoreSnapshot, snapshotWorktree } from '../platform/git.js';
import { skillNames } from '../db/skillNames.js';
import type { Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { signedBy } from '../people/people.ee.js';
import { noteDecided } from '../people/attention.js';
import { DAY_MS } from '../platform/units.js';
import { present } from '../platform/present.shared.js';
import { MOVER, leadMoves, personMoves } from '../shapes/taskMoves.shared.js';
import { skipsDelivery } from '../flows/dispatcher.js';

const MAX_CRITERIA = 30;
const CRITERION_LENGTH = 500;
const criterion = z.union([z.string().trim().min(1).max(CRITERION_LENGTH).transform((text): Criterion => ({ text, done: false })), z.object({ text: z.string().trim().min(1).max(CRITERION_LENGTH), done: z.boolean().default(false) })]);
const criteriaInput = z.array(criterion).max(MAX_CRITERIA);

function storyFor(projectId: string, id: string): string {
  const story = getTask(id);
  if (!story || story.project_id !== projectId || story.kind !== 'story') throw new CommandError('not_found', m().storyMissing(id));
  return story.id;
}

const MAX_NEEDS = 20;
const MAX_TASK_PAGES = 10;
const pagesFor = (projectId: string, ids: string[]) => [...new Set(ids)].filter((id) => { const page = getMemory(id); return page?.project_id === projectId && page.status === 'active'; });
type CreateInput = z.infer<typeof taskCreate.input>;

const MAX_ROUTE_REASON = 500;
const MAX_FOLLOW_UP = 500;
function routeFor(project: Project, input: CreateInput, free: boolean): { pipeline: Pipeline | undefined; agent: Agent | undefined; typed: string | undefined } {
  const pipelines = listPipelines();
  const asked = free && input.pipeline ? pipelines.find((p) => p.id === input.pipeline || p.name === input.pipeline) : undefined;
  if (free && input.pipeline && !asked) throw new CommandError('not_found', m().pipelineUnknown(input.pipeline, pipelines.map((p) => `${p.id} (${p.name})`).join(', ')));
  const agent = input.agent_id && !asked ? listAgents().find((a) => a.id === input.agent_id) : undefined;
  if (input.agent_id && !asked && !agent) throw new CommandError('not_found', m().agentMissing);
  if (!free && agent && agent.read_only !== 1) throw new CommandError('forbidden', m().readerOnly(agent.name));
  const typed = input.props ? flowOfType(projectProperties(project), propsFor(project.id, {}, input.props)) : undefined;
  return { pipeline: asked ?? (agent ? undefined : pipelines.find((p) => p.id === typed) ?? getPipeline(project.pipeline_id ?? null)), agent, typed };
}
export function authorFor(actor: Actor): string | undefined {
  if (actor.kind !== 'agent') return signedBy(personOf(actor));
  return actor.taskId ? getTask(actor.taskId)?.author : signedBy();
}
function startValues(projectId: string, pipeline: Pipeline | undefined, given: Record<string, unknown> | undefined): Record<string, unknown> | null {
  const form = pipeline ? flowOf({ pipeline_id: pipeline.id, run_id: null })?.inputs ?? null : null;
  if (!form) return null;
  const values = checkedValues(form, given ?? {});
  knownFiles(projectId, form, values);
  return values;
}

interface Route { pipeline: Pipeline | undefined; agent: Agent | undefined; typed: string | undefined; reason: string | undefined; chooser: string | undefined }
function noteRoute(task: Task, { pipeline, agent, typed, reason, chooser }: Route) {
  if (!chooser) return;
  const way = agent?.name ?? pipeline?.name ?? '';
  const detail = JSON.stringify({ route: { by: chooser, pipeline_id: agent ? null : pipeline?.id ?? null, agent_id: agent?.id ?? null } });
  addEvent(task.id, 'system', 'dock', reason ? m().routeChosen(chooser, way, reason) : m().routeUnexplained(chooser, way), { detail });
  const ofType = typed && typed !== pipeline?.id && !agent ? getPipeline(typed) : undefined;
  if (ofType) addEvent(task.id, 'system', 'dock', m().routeAgainstType(ofType.name));
}

function answerFor(task: Task, askerId: string | null) {
  const asker = askerId ? getTask(askerId) : undefined;
  if (!asker) return;
  setTask(task.id, { called_by: asker.id }, false);
  addEvent(task.id, 'system', 'dock', m().answerFor(asker.title));
}

function noteOrigin(task: Task, actor: Actor, route: Omit<Route, 'chooser'> & { followUp: string | undefined }) {
  if (actor.kind === 'lead') setTask(task.id, { conversation_id: actor.conversationId ?? null, follow_up: route.followUp ?? '' }, false);
  if (actor.kind === 'lead' && route.followUp) addChat(task.project_id, 'follow_up', JSON.stringify({ task_id: task.id, title: task.title, plan: route.followUp }), actor.conversationId ? { conversationId: actor.conversationId } : {});
  if (actor.kind === 'external') addEvent(task.id, 'system', 'dock', m().createdBy(actorName(actor)));
  if (task.kind !== 'story') noteRoute(task, { ...route, chooser: actor.kind === 'operator' ? undefined : actorName(actor) });
  if (actor.kind === 'agent' && route.agent) answerFor(task, actor.taskId);
}

function fillNew(task: Task, input: CreateInput, free: boolean) {
  if (free && input.skills.length) setTask(task.id, { skills: JSON.stringify(input.skills) }, false);
  if (free && input.pages.length) setTask(task.id, { pages: JSON.stringify(pagesFor(task.project_id, input.pages)) }, false);
  if (input.props) setTask(task.id, { props: JSON.stringify(propsFor(task.project_id, {}, input.props)) }, false);
  fieldsFor(task.id, input.props);
  if (input.needs.length) setTask(task.id, { needs: JSON.stringify(needsFor(task, input.needs)) }, false);
  if (input.criteria.length) setTask(task.id, { criteria: JSON.stringify(input.criteria) }, false);
}

const AGENTS_START = 'on';
const mayStart = (actor: Actor, project: Project) => actor.kind !== 'agent' || project.agents_start === AGENTS_START;
export const taskCancelFollowUp = define({
  name: 'task.cancel_follow_up', lead: 'never', effect: 'write',
  description: 'Cancel what the lead agent said it would do once this task is accepted: it will not come back to the conversation for it.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    if (!getTask(id)) throw new CommandError('not_found', m().taskNotFound);
    setTask(id, { follow_up: '' });
    return { ok: true };
  },
});

export const taskCreate = define({
  name: 'task.create',
  rules: 'free',
  effect: 'write',
  description: 'Create a task in a project. It lands in the backlog; start: true queues it for the dispatcher at once. pages: ids of knowledge pages put into the prompt of the task agent in full.',
  input: z.object({
    project_id: z.string(),
    title: z.string().trim().min(1),
    description: z.string().default(''),
    pipeline: z.string().nullish(),
    agent_id: z.string().nullish(),
    start: z.boolean().default(false),
    skills: z.array(z.string()).default([]),
    pages: z.array(z.string()).max(MAX_TASK_PAGES).default([]),
    props: z.record(z.string(), z.unknown()).optional(),
    needs: z.array(z.string()).max(MAX_NEEDS).default([]),
    kind: z.enum(TASK_KINDS).default('task'),
    parent_id: z.string().nullish(),
    criteria: criteriaInput.default([]),
    follow_up: z.string().trim().max(MAX_FOLLOW_UP).optional().describe('What the lead agent will do with the result to finish the person\'s request, when the task does only part of it; DuckDock brings the lead agent back once with the result when the task is accepted.'),
    route_reason: z.string().trim().max(MAX_ROUTE_REASON).optional().describe('Why this pipeline or agent: kept on the task so a person sees the choice and can change it.'),
    inputs: z.record(z.string(), z.unknown()).optional().describe('Values of the start form of the pipeline (its inputs, a JSON Schema): field id to value; a file field takes the id file.upload answered.'),
  }),
  run: (input, actor): Task => {
    const project = getProject(input.project_id);
    if (!project) throw new CommandError('not_found', m().taskNeedsProjectAndTitle);
    const free = actor.kind !== 'agent';
    const { pipeline, agent, typed } = routeFor(project, input, free);
    const inputs = startValues(project.id, pipeline, input.inputs);
    const story = input.kind === 'story';
    if (story && (input.parent_id || input.start)) throw new CommandError('invalid', m().storyHoldsOnly);
    const task = createTask({
      project_id: project.id, title: input.title, description: input.description, kind: input.kind, author: authorFor(actor) ?? '', origin: actor.kind,
      parent_id: input.parent_id ? storyFor(project.id, input.parent_id) : null,
      pipeline_id: story ? null : pipeline?.id ?? null, agent_id: story || pipeline ? null : agent?.id ?? listAgents()[0]?.id ?? null,
    });
    fillNew(task, input, free);
    if (inputs) setTask(task.id, { inputs: JSON.stringify(inputs) }, false);
    noteOrigin(task, actor, { pipeline, agent, typed, reason: input.route_reason, followUp: input.follow_up });
    if (input.start && mayStart(actor, project)) { movedBy(task.id, { by: moverOf(actor), why: m().whyStarted }, () => setTask(task.id, { status: 'ready' })); queueChanged(); }
    return present(getTask(task.id), 'task');
  },
  touches: (_, made) => [{ kind: 'task', id: made.id, act: 'creates' }],
});

const invalid = <T>(work: () => T): T => { try { return work(); } catch (e) { throw new CommandError('invalid', e instanceof Error ? e.message : String(e)); } };
function propsFor(projectId: string, current: TaskProps, changes: Record<string, unknown>): TaskProps {
  const project = getProject(projectId);
  return invalid(() => changeProps(project ? projectProperties(project) : [], current, splitProps(changes).user));
}
const fieldsFor = (taskId: string, changes: Record<string, unknown> | undefined) => { if (changes) invalid(() => setPluginFields(taskId, splitProps(changes).plugin)); };
function guardedChange(before: Task | null, patch: Partial<Task>, props: Record<string, unknown> | undefined, actor: Actor): Record<string, unknown> {
  const fields = props ? splitProps(props).plugin : {};
  const verdict = taskChangeAllowed({ before, patch, fields, actor: actorName(actor) });
  if ('refused' in verdict) throw new CommandError('forbidden', verdict.refused);
  return { ...fields, ...verdict.fields };
}


function needsFor(task: Task, ids: string[]): string[] {
  const needs = [...new Set(ids)];
  const reaches = (from: string, seen: string[]): boolean => from === task.id || (!seen.includes(from) && taskNeeds(getTask(from) ?? { needs: '[]' }).some((next) => reaches(next, [...seen, from])));
  for (const id of needs) {
    const other = getTask(id);
    if (!other) throw new CommandError('not_found', m().needMissing(id));
    if (reaches(id, [])) throw new CommandError('invalid', m().needCircle(task.title, other.title));
  }
  return needs;
}

export const signed = (actor: Actor) => (actor.kind === 'operator' ? actor.person?.name ?? MOVER.person : actor.kind === 'lead' ? MOVER.dock : actorName(actor));
export const moverOf = (actor: Actor) => (actor.kind === 'lead' ? MOVER.lead : actor.kind === 'operator' ? actor.person?.name ?? MOVER.person : actorName(actor));

type UpdateInput = z.infer<typeof taskUpdate.input>;

function contentFor(task: Task, input: UpdateInput): Partial<Task> {
  const f: Partial<Task> = {};
  if (input.title !== undefined) f.title = input.title;
  if (input.description !== undefined) f.description = input.description;
  if (input.skills !== undefined) f.skills = JSON.stringify(skillNames(input.skills));
  if (input.pages !== undefined) f.pages = JSON.stringify(pagesFor(task.project_id, input.pages));
  if (input.props) f.props = JSON.stringify(propsFor(task.project_id, taskProps(task), input.props));
  if (input.needs) f.needs = JSON.stringify(needsFor(task, input.needs));
  if (input.criteria) f.criteria = JSON.stringify(input.criteria);
  if (input.parent_id !== undefined) {
    if (task.kind === 'story') throw new CommandError('invalid', m().storyHoldsOnly);
    f.parent_id = input.parent_id ? storyFor(task.project_id, input.parent_id) : null;
  }
  return f;
}
function rerouteFor(task: Task, input: UpdateInput): Partial<Task> {
  const f: Partial<Task> = {};
  if (input.pipeline_id !== undefined) {
    if (!getPipeline(input.pipeline_id)) throw new CommandError('not_found', m().pipelineMissing);
    Object.assign(f, { pipeline_id: input.pipeline_id, agent_id: null, stage_id: null, loops: 0 });
  } else if (input.agent_id !== undefined) {
    if (!getAgent(input.agent_id)) throw new CommandError('not_found', m().agentMissing);
    Object.assign(f, { agent_id: input.agent_id, pipeline_id: null, stage_id: null, loops: 0 });
  }
  if ((f.pipeline_id !== undefined || f.agent_id !== undefined) && task.status === 'running') throw new CommandError('conflict', m().agentStillRunning);
  return f;
}
function moveTo(task: Task, status: Status, actor: Actor): Partial<Task> {
  const allowed = actor.kind === 'lead' ? leadMoves(task.status) : personMoves(task.status);
  if (!allowed.includes(status)) throw new CommandError('invalid', m().agentsMoveHere(m().statusNames[task.status], m().statusNames[status]));
  if (task.status === 'running') stopRun(task.id);
  return { status, activity: '' };
}

export const taskUpdate = define({
  name: 'task.update',
  touches: ({ id }) => [{ kind: 'task', id, act: 'changes' }],
  effect: 'write',
  description: 'Change a task: title, description, skills, pages (ids of knowledge pages the task agent is given in full), route (a pipeline or a single agent), or its status. status "ready" queues it, "backlog" parks it; a running task is stopped first.',
  input: z.object({
    id: z.string(),
    title: z.string().trim().min(1).optional(),
    description: z.string().optional(),
    skills: z.array(z.string()).optional(),
    pages: z.array(z.string()).max(MAX_TASK_PAGES).optional(),
    props: z.record(z.string(), z.unknown()).optional(),
    needs: z.array(z.string()).max(MAX_NEEDS).optional(),
    parent_id: z.string().nullable().optional(),
    criteria: criteriaInput.optional(),
    pipeline_id: z.string().optional(),
    agent_id: z.string().optional(),
    status: z.enum(STATUSES).optional(),
  }),
  run: (input, actor): Task => {
    const task = reach(input.id, actor);
    const f = contentFor(task, input);
    if (task.kind === 'story' && (input.status || input.pipeline_id !== undefined || input.agent_id !== undefined)) throw new CommandError('invalid', m().storyFollows(storyTasks(task.id).length));
    Object.assign(f, rerouteFor(task, input));
    if (input.status && input.status !== task.status) Object.assign(f, moveTo(task, input.status, actor));
    const skips = f.status === 'done' && skipsDelivery(task);
    transaction(() => {
      fieldsFor(task.id, guardedChange(task, f, input.props, actor));
      movedBy(task.id, { by: moverOf(actor), why: '', skips }, () => setTask(task.id, f));
    });
    if (skips) noteReport(task.id, { decided: { ts: Date.now(), kind: 'closed', text: m().closedUnmerged(task.title, task.branch ?? '') } });
    queueChanged();
    return present(getTask(task.id), 'task');
  },
});

export const taskWaitFor = define({
  name: 'task.wait_for',
  effect: 'write',
  lead: 'never',
  description: 'A task agent says its own task cannot go on until another task is done: the task is put back in the queue and starts again, in the same session, once that task is done. A wait that would close a circle is refused.',
  input: z.object({ task_id: z.string(), waits_for: z.string(), why: z.string().trim().min(1) }),
  run: ({ task_id, waits_for, why }, actor) => {
    const task = getTask(task_id);
    if (!task || actor.kind !== 'agent' || actor.taskId !== task.id) throw new CommandError('not_found', m().taskNotFound);
    const needs = needsFor(task, [...taskNeeds(task), waits_for]);
    setTask(task.id, { needs: JSON.stringify(needs) }, false);
    const other = getTask(waits_for);
    addEvent(task.id, 'system', 'dock', m().waitsForTask(actorName(actor), other?.title ?? waits_for, why));
    if (other?.status === 'backlog' && getProject(task.project_id)?.agents_start !== AGENTS_START) addEvent(task.id, 'system', 'dock', m().waitsForStart(other.title));
    return { waits_for, needs };
  },
});

function ownRoute(id: string, actor: Actor): Task {
  const task = reach(id, actor);
  if (task.kind === 'story') throw new CommandError('invalid', m().storyFollows(storyTasks(task.id).length));
  return task;
}

export const taskMessage = define({
  name: 'task.message',
  rules: 'free',
  touches: ({ id }) => [{ kind: 'task', id, act: 'writes' }],
  effect: 'write',
  description: "Send a message to a task's agent: an answer, a clarification or a rework request. It continues the agent's session; a task that is not running is queued.",
  input: z.object({ id: z.string(), text: z.string().trim().min(1) }),
  run: (input, actor): Task => {
    const task = ownRoute(input.id, actor);
    addEvent(task.id, 'user', signed(actor), input.text);
    const stays = task.status === 'running' || (task.status === 'done' && actor.kind === 'lead');
    movedBy(task.id, { by: moverOf(actor), why: m().whyMessage }, () => setTask(task.id, { pending_input: [task.pending_input, input.text].filter(Boolean).join('\n\n'), ...(stays ? {} : { status: 'ready' }) }));
    queueChanged();
    return present(getTask(task.id), 'task');
  },
});

export const taskSteer = define({
  name: 'task.steer',
  touches: ({ id }) => [{ kind: 'task', id, act: 'writes' }],
  effect: 'write',
  description: "Send the messages waiting for a running task's agent now, while it works, instead of after its run ends. The agent reads them before its next step. Only agents whose runtime takes messages mid-run can get them; send the message with task.message first.",
  input: z.object({ id: z.string() }),
  run: (input, actor): Task => {
    const task = ownRoute(input.id, actor);
    const waiting = task.pending_input.trim();
    if (task.status !== 'running' || !waiting) throw new CommandError('conflict', m().nothingToSteer);
    if (!steer(task.id, waiting)) throw new CommandError('conflict', m().cannotSteer);
    setTask(task.id, { pending_input: '' });
    addEvent(task.id, 'system', 'dock', m().sentNow);
    return present(getTask(task.id), 'task');
  },
});

function toldAgent(task: Task, actor: Actor, told: string, goesOn: boolean): Task {
  addEvent(task.id, 'user', signed(actor), told);
  movedBy(task.id, { by: moverOf(actor), why: m().whyMessage }, () => setTask(task.id, { pending_input: [task.pending_input, told].filter(Boolean).join('\n\n'), ...(goesOn ? { status: 'ready' } : {}) }));
  queueChanged();
  return present(getTask(task.id), 'task');
}

export const ACCESS_CHOICES = ['task', 'project', 'refuse'] as const;
export const taskAccess = define({
  name: 'task.access',
  touches: ({ id }) => [{ kind: 'task', id, act: 'writes' }],
  effect: 'write',
  description: "Answer a task agent's request to reach an internet host its project does not list: task opens it for this task only, project adds it to the project's hosts, refuse keeps it closed for this task. When no request is left open, the agent continues in its session.",
  input: z.object({ id: z.string(), host: z.string().trim().min(1), choice: z.enum(ACCESS_CHOICES) }),
  run: async (input, actor): Promise<Task> => {
    const task = ownRoute(input.id, actor);
    const report = taskReport(task);
    const asked = report.held?.hosts ?? [];
    if (task.status !== 'review' || !report.held || !asked.includes(input.host)) throw new CommandError('conflict', m().hostNotAsked(input.host));
    const project = getProject(task.project_id);
    if (input.choice === 'project' && project) await run(projectUpdate, { id: project.id, hosts: [input.host] }, actor);
    const access = report.access ?? { allowed: [], refused: [] };
    const told = { task: m().hostAllowedTask, project: m().hostAllowedProject, refuse: m().hostRefused }[input.choice](input.host);
    const left = asked.filter((host) => host !== input.host);
    noteReport(task.id, {
      held: { ...report.held, hosts: left },
      access: { allowed: input.choice === 'task' ? [...access.allowed, input.host] : access.allowed, refused: input.choice === 'refuse' ? [...access.refused, input.host] : access.refused },
    });
    return toldAgent(task, actor, told, !left.length);
  },
});

export const DENIAL_CHOICES = ['continue', 'return', 'stop'] as const;
const MAX_NOTE_CHARS = 4_000;
export const taskDenied = define({
  name: 'task.denied',
  lead: 'ask',
  touches: ({ id }) => [{ kind: 'task', id, act: 'writes' }],
  effect: 'write',
  description: "Decide about a task DuckDock stopped because its agent's actions were refused again and again: continue lets the agent go on in its session with the count started again, return sends it back to the agent with the note, stop leaves the task stopped with its working copy.",
  input: z.object({ id: z.string(), choice: z.enum(DENIAL_CHOICES), note: z.string().trim().max(MAX_NOTE_CHARS).optional() }),
  run: (input, actor): Task => {
    const task = ownRoute(input.id, actor);
    const report = taskReport(task);
    if (task.status !== 'review' || !report.held?.denials?.length) throw new CommandError('conflict', m().denialsNotHeld);
    if (input.choice === 'return' && !input.note) throw new CommandError('invalid', m().denialsNoteRequired);
    noteReport(task.id, { held: null });
    if (input.choice === 'stop') {
      addEvent(task.id, 'user', signed(actor), m().denialsStopped);
      movedBy(task.id, { by: moverOf(actor), why: m().whyStopped }, () => setTask(task.id, { status: 'blocked', activity: '' }));
      return present(getTask(task.id), 'task');
    }
    const told = input.choice === 'return' ? m().denialsReturned(input.note ?? '') : m().denialsContinue;
    return toldAgent(task, actor, told, true);
  },
});

const MAX_COMMENT_CHARS = 4_000;
export const taskComment = define({
  name: 'task.comment',
  rules: 'free',
  touches: ({ id }) => [{ kind: 'task', id, act: 'writes' }],
  effect: 'write',
  description: "Leave a comment on a task for the people working with it: a note, a question to a colleague, a link. Unlike task.message it does not wake or redirect the task's agent; the agent sees the latest comments the next time it starts on the task.",
  input: z.object({ id: z.string(), text: z.string().trim().min(1).max(MAX_COMMENT_CHARS) }),
  run: (input, actor) => {
    const task = reach(input.id, actor);
    return addEvent(task.id, COMMENT, signed(actor), input.text);
  },
});

export const taskRunFrom = define({
  name: 'task.runFrom',
  effect: 'write',
  description: "Run a task again from one step of its flow (by step id or name): the step is repeated with what it was last given, and the task goes on from there. Refused while the task is running, and for a person's step.",
  input: z.object({ id: z.string(), step: z.string().min(1) }),
  run: (input, actor): Task => {
    const task = ownRoute(input.id, actor);
    if (task.status === 'running') throw new CommandError('conflict', m().runFromWhileRunning);
    const stage = flowOf({ pipeline_id: task.pipeline_id, run_id: null })?.stages.find((s) => s.id === input.step || s.name === input.step);
    if (!stage) throw new CommandError('not_found', m().runFromNoStep(input.step));
    if (byHuman(stepType(stage.kind))) throw new CommandError('invalid', m().runFromPerson(stage.name));
    const last = taskRuns(task.id).flatMap((r) => r.steps.toReversed()).find((s) => s.node_id === stage.id);
    runEnds(task.id, 'stopped');
    addEvent(task.id, 'system', signed(actor), m().runFromSaid(stage.name));
    movedBy(task.id, { by: moverOf(actor), why: '' }, () => setTask(task.id, { stage_id: stage.id, loops: 0, wake: null, status: 'ready', activity: '', pending_input: task.pending_input || last?.input || '' }));
    queueChanged();
    return present(getTask(task.id), 'task');
  },
});

export const taskStop = define({
  name: 'task.stop',
  rules: 'free',
  effect: 'destructive',
  description: 'Stop the agent that is working on the task. The task stays, with its worktree.',
  input: z.object({ id: z.string() }),
  run: (input, actor): { stopped: boolean } => {
    const task = reach(input.id, actor);
    if (!stopRun(task.id)) return { stopped: false };
    announce('runOver', { taskId: task.id, how: 'stopped' });
    movedBy(task.id, { by: moverOf(actor), why: m().whyStopped }, () => setTask(task.id, { status: 'blocked', activity: '' }));
    queueChanged();
    return { stopped: true };
  },
});

const FINISHED: Status = 'done';

export const taskArchive = define({
  name: 'task.archive',
  effect: 'write',
  description: 'Archive a finished task (it leaves the board and stays readable in the archive), or bring it back with archived: false.',
  input: z.object({ id: z.string(), archived: z.boolean().default(true) }),
  run: (input, actor) => {
    const task = reach(input.id, actor);
    if (input.archived && task.status !== FINISHED) throw new CommandError('conflict', m().archiveOnlyDone);
    if (input.archived) noteDecided(task.project_id, m().decidedArchived(task.title));
    return setTask(task.id, { archived: input.archived ? Date.now() : null }, false) ?? task;
  },
});

export const tasksArchiveDone = define({
  name: 'tasks.archiveDone',
  effect: 'write',
  description: 'Archive every finished task of a project.',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }): { archived: number } => {
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    const done = listTasks().filter((t) => t.project_id === project_id && t.status === FINISHED && !t.archived);
    for (const t of done) setTask(t.id, { archived: Date.now() }, false);
    return { archived: done.length };
  },
});

export function archiveOld(now = Date.now()) {
  const keep = new Map(listProjects().map((p) => [p.id, p.archive_days]));
  for (const t of listTasks()) {
    const days = keep.get(t.project_id) ?? 0;
    if (days > 0 && t.status === FINISHED && !t.archived && now - t.updated > days * DAY_MS) setTask(t.id, { archived: now }, false);
  }
}

export const taskDelete = define({
  name: 'task.delete',
  effect: 'destructive',
  description: 'Delete a task with its worktree. Work the worktree holds is kept as a snapshot for 30 days.',
  input: z.object({ id: z.string() }),
  run: async (input, actor): Promise<{ snapshot: boolean }> => {
    if (actor.kind !== 'operator' && actor.kind !== 'external') throw new CommandError('forbidden', m().onlyPersonDeletes);
    const task = getTask(input.id);
    if (!task) return { snapshot: false };
    stopRun(task.id);
    const project = getProject(task.project_id);
    const snapshot = project ? await snapshotWorktree(project, task).catch((e: unknown) => { throw new CommandError('conflict', m().snapshotFailed(e instanceof Error ? e.message : String(e))); }) : false;
    if (project) await removeWorktree(project, task).catch(() => {});
    forgetInputFiles(task);
    announce('runOver', { taskId: task.id, how: 'deleted' });
    deleteTask(task.id);
    queueChanged();
    return { snapshot };
  },
});

export const snapshotRestore = define({
  name: 'snapshot.restore',
  lead: 'ask',
  effect: 'write',
  description: 'Bring the kept work of a deleted task back as a branch of the project (duckdock/restored-<id>).',
  input: z.object({ project_id: z.string(), id: z.string().regex(/^[\w-]+$/) }),
  run: async (input): Promise<{ branch: string }> => {
    const project = getProject(input.project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    if (!(await listSnapshots(project)).some((s) => s.id === input.id)) throw new CommandError('not_found', m().snapshotMissing);
    return { branch: await restoreSnapshot(project, input.id) };
  },
});

export function expireOldSnapshots() { for (const p of listProjects()) void expireSnapshots(p).catch(() => {}); }
