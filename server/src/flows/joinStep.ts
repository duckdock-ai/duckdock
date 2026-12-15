import { z } from 'zod';
import { addEvent, flowStore, getAgent, getTask, inputLeft, moveTask, newId, setTask, type FlowStep, type Pipeline, type Project, type Stage, type Task } from '../db.js';
import { readJson } from '../platform/stored.js';
import { m } from '../platform/i18n.js';
import { TASK_BRANCHES, branchFrom, commitWork, dropTaskCopy, mergeBranchIn, removeWorktree } from '../platform/git.js';
import { byHuman } from '../shapes/performers.shared.js';
import { PASS, START } from '../shapes/pipeline.shared.js';
import { ends, holds, type StepResult } from '../shapes/stepResult.shared.js';
import { joinFor, linesFrom, regionFrom } from '../shapes/fork.shared.js';
import { BRANCH_STATE, JOIN_CONFLICT, JOIN_RETURN, JOIN_VERDICT, blindLabel, combinesFields, isBlind, joinRules, joinVerdict, joinsFiles, type BranchEnd, type BranchState } from '../shapes/join.shared.js';
import { flowOf, stepBegins } from './flow.js';
import { isJoin, pastIdle, stageAt } from './route.js';
import { isAuthor, skipped, stepType, writesFiles } from './steps.js';
import { forgetMissed, later, thisStep, wake } from './callStep.js';
import { ChildrenRefused, createChildren } from './childTasks.js';
import { withTask } from './stepText.js';
import { stopRun } from './agentRun.js';
import { workplace } from './agentStart.js';
import { openPlaceFor } from '../places/places.js';
import { announce } from '../platform/lifecycle.js';
import { performedFor } from './stepPerformer.js';

const BRANCH_TEXT_CHARS = 8000;
const BRANCH_TITLE_SEPARATOR = ' · ';
export const joinRemarks = (step: string) => `The branches that met at "${step}" sent the work back. All remarks together:`;
export const joinConflictInput = (label: string, files: string) => `The changes of the branch "${label}" conflict with the task's working copy. Files:\n${files}\nBring them together by hand.`;

export const laneShape = z.object({
  join: z.string(),
  line: z.number().int(),
  name: z.string(),
  shares: z.boolean().optional(),
  arrived: z.boolean().optional(),
  by: z.string().optional(),
  input: z.string().optional(),
  stopped: z.boolean().optional(),
});
export type Lane = z.infer<typeof laneShape>;
export const laneOf = (task: Pick<Task, 'lane'>): Lane | null => (task.lane ? readJson(task.lane, laneShape.nullable(), null) : null);
export const sharesCopy = (task: Pick<Task, 'lane'>): boolean => laneOf(task)?.shares === true;
export const arrivesAt = (task: Pick<Task, 'lane'>, next: Stage): boolean => laneOf(task)?.join === next.id;

export function arrive(task: Task, join: Stage, by: string, input: string | undefined): void {
  const lane = laneOf(task);
  if (!lane) return;
  setTask(task.id, { lane: JSON.stringify({ ...lane, arrived: true, by, ...(input ? { input: input.slice(0, BRANCH_TEXT_CHARS) } : {}) }) }, false);
  moveTask(task.id, m().branchArrived, { status: 'done', activity: '', stage_id: null });
  announce('branchArrived', { taskId: task.id, join: join.name, outcome: by });
}

interface Branch { label: string; state: BranchState; by: string; returned: boolean; step: string; text: string; output: unknown; task: string; branch: string | null; own: boolean; spent: { tokens_in: number; tokens_out: number } }

const doneSteps = (task: Pick<Task, 'run_id'>): FlowStep[] => (task.run_id ? flowStore.steps(task.run_id).filter((one) => one.status === 'done') : []);
const outputOf = (step: FlowStep | undefined): unknown => (step?.output ? readJson(step.output, z.unknown(), null) : null);
const summaryShape = z.object({ summary: z.string() }).loose();
const textOf = (output: unknown, note: string): string => summaryShape.safeParse(output).data?.summary ?? note;

function stateOf(child: Task, lane: Lane): BranchState {
  if (lane.stopped) return BRANCH_STATE.stopped;
  if (lane.arrived) return BRANCH_STATE.arrived;
  if (child.status === 'done') return BRANCH_STATE.skipped;
  return child.status === 'blocked' || child.archived ? BRANCH_STATE.failed : BRANCH_STATE.live;
}

type Returning = (outcome: string) => boolean;
const returningIn = (flow: Pipeline): Returning => (outcome) => outcome !== PASS && flow.stages.some((one) => stepType(one.kind)?.outcomes.some((o) => o.id === outcome && o.rework === true));

function branchOf(child: Task, returning: Returning): Branch {
  const lane = laneOf(child) ?? { join: '', line: 0, name: child.title };
  const last = doneSteps(child).at(-1);
  const output = outputOf(last);
  return {
    label: lane.name, state: stateOf(child, lane), by: lane.by ?? '', returned: lane.arrived === true && returning(lane.by ?? PASS), step: last?.name ?? '', output, task: child.id, branch: child.branch, own: lane.shares !== true,
    text: (lane.input || textOf(output, last?.note ?? '')).slice(0, BRANCH_TEXT_CHARS), spent: { tokens_in: child.tokens_in, tokens_out: child.tokens_out },
  };
}

const endOf = (branch: Branch): BranchEnd => (branch.state === BRANCH_STATE.arrived ? { state: branch.state, returned: branch.returned } : { state: branch.state });

function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const [a, b] = [out[i], out[j]];
    if (a !== undefined && b !== undefined) { out[i] = b; out[j] = a; }
  }
  return out;
}

const recordShape = z.record(z.string(), z.unknown());
function fieldsOf(branches: Branch[]): Record<string, unknown[]> {
  const fields: Record<string, unknown[]> = {};
  for (const branch of branches) {
    const whole = recordShape.safeParse(branch.output).data ?? {};
    const object = recordShape.safeParse(whole.data).data ?? whole;
    for (const [key, value] of Object.entries(object)) (fields[key] ??= []).push(value);
  }
  return fields;
}

function shown(branches: Branch[], blind: boolean) {
  return branches.map((one) => (blind
    ? { label: one.label, state: one.state, text: one.text, output: one.output, ...(one.own && one.branch ? { branch: one.branch } : {}) }
    : { label: one.label, state: one.state, by: one.by, step: one.step, text: one.text, output: one.output, task: one.task, ...(one.own && one.branch ? { branch: one.branch } : {}), spent: one.spent }));
}

function labelled(task: Task, stage: Stage, branches: Branch[]): Branch[] {
  if (!isBlind(stage.settings)) return branches;
  const mixed = shuffled(branches).map((one, at) => ({ ...one, label: blindLabel(at) }));
  addEvent(task.id, 'system', 'dock', m().joinRevealed(stage.name, mixed.map((one) => `${one.label}: ${getTask(one.task)?.title ?? one.task}`).join('\n')));
  return mixed;
}

async function brought(task: Task, project: Project, branches: Branch[]): Promise<{ label: string; files: string[] } | null> {
  const writing = branches.filter((one) => one.state === BRANCH_STATE.arrived && one.own && one.branch);
  if (!writing.length) return null;
  const place = await workplace(project, task, await openPlaceFor(task, null, null, project));
  setTask(task.id, place, false);
  for (const one of writing) {
    const files = await mergeBranchIn(place.worktree, one.branch ?? '');
    if (files.length) return { label: one.label, files };
    const child = getTask(one.task);
    if (child) { await dropTaskCopy(project, child); setTask(child.id, { worktree: null }, false); }
  }
  return null;
}

async function putAway(project: Project, branches: Branch[]): Promise<void> {
  for (const one of branches.filter((branch) => branch.own)) {
    const child = getTask(one.task);
    if (!child?.worktree) continue;
    await removeWorktree(project, child);
    setTask(child.id, { worktree: null }, false);
  }
}

async function settled(task: Task, project: Project, stage: Stage, all: Branch[]): Promise<StepResult> {
  const verdict = joinVerdict(all.map(endOf), joinRules(stage.settings));
  const branches = labelled(task, stage, all);
  const arrived = branches.filter((one) => one.state === BRANCH_STATE.arrived);
  if (verdict === JOIN_VERDICT.fail) throw new Error(m().joinFailed(stage.name, branches.filter((one) => one.state === BRANCH_STATE.failed).map((one) => one.label).join(', ')));
  const text = arrived.map((one) => `## ${one.label}\n${one.text}`).join('\n\n');
  const asked = withTask(stage.settings?.ask ?? '', task).trim();
  const output = { arrived: arrived.length, skipped: branches.filter((one) => one.state === BRANCH_STATE.skipped).length, failed: branches.filter((one) => one.state === BRANCH_STATE.failed).length, text, branches: shown(branches, isBlind(stage.settings)), ...(combinesFields(stage.settings) ? { fields: fieldsOf(arrived) } : {}) };
  const note = m().joinDone(stage.name, arrived.length, branches.length);
  if (joinsFiles(stage.settings)) {
    const clash = await brought(task, project, branches);
    if (clash) return ends(JOIN_CONFLICT, { note: m().joinConflict(stage.name, clash.label, clash.files.join(', ')), input: joinConflictInput(clash.label, clash.files.join('\n')), output });
  }
  await putAway(project, branches);
  if (verdict === JOIN_VERDICT.return) {
    const remarks = arrived.filter((one) => one.returned).map((one, i) => `${i + 1}. ${one.label}\n${one.text}`).join('\n\n');
    return ends(JOIN_RETURN, { note, input: `${joinRemarks(stage.name)}\n\n${remarks}`, output });
  }
  return ends(PASS, { note, input: [asked, text].filter(Boolean).join('\n\n'), output });
}

function stopRest(children: Task[]): void {
  for (const child of children) {
    const lane = laneOf(child);
    if (!lane || stateOf(child, lane) !== BRANCH_STATE.live) continue;
    stopRun(child.id);
    setTask(child.id, { status: 'blocked', activity: '', lane: JSON.stringify({ ...lane, stopped: true }) });
    addEvent(child.id, 'system', 'dock', m().branchNotNeeded);
  }
}

interface Spawned { child: Task; start: Stage }
async function forkedCopy(task: Task, project: Project, child: Task, writes: boolean): Promise<Partial<Task>> {
  if (!writes) return task.worktree ? { worktree: task.worktree, branch: task.branch } : {};
  const branch = `${TASK_BRANCHES}${child.id}`;
  if (task.worktree && task.branch) {
    await commitWork(task.worktree, task.title);
    await branchFrom(project.repo_path, branch, task.branch);
  }
  return { branch };
}

interface Fork { task: Task; project: Project; flow: Pipeline; stage: Stage }
interface Start { start: Stage; line: number }
const writesIn = (flow: Pipeline, start: Stage, join: Stage): boolean => [...regionFrom(flow.edges, start.id, join.id)].some((id) => { const one = stageAt(flow, id); return !!one && writesFiles(one) && !(isAuthor(one) && getAgent(one.agent_id)?.read_only === 1); });

async function laid({ task, project, flow, stage }: Fork, child: Task, { start, line }: Start): Promise<Spawned> {
  const writes = writesIn(performedFor(flow, task), start, stage);
  const runId = newId();
  flowStore.addRun({ id: runId, project_id: task.project_id, task_id: child.id, flow_id: flow.id, flow_name: flow.name, version_id: flow.version_id ?? '', status: 'running', source: 'branch', input: '{}', started: Date.now(), ended: null });
  const lane: Lane = { join: stage.id, line, name: start.name, ...(writes ? {} : { shares: true }) };
  const copy = await forkedCopy(task, project, child, writes);
  const made = setTask(child.id, { called_by: task.id, agent_id: task.agent_id, inputs: task.inputs, pages: task.pages, skills: task.skills, run_id: runId, stage_id: start.id, pending_input: task.pending_input, lane: JSON.stringify(lane), ...copy }, false) ?? child;
  return { child: made, start };
}

function begin(flow: Pipeline, spawn: Spawned[]): void {
  for (const { child, start } of spawn) {
    if (!byHuman(stepType(start.kind))) { setTask(child.id, { status: 'ready' }); continue; }
    stepBegins(child, flow, start, child.pending_input.trim());
    moveTask(child.id, m().whyAtPerson(start.name), { status: 'review', activity: '' });
  }
  wake.tick();
}

async function forked(task: Task, project: Project, flow: Pipeline, stage: Stage, targets: string[]): Promise<StepResult | null> {
  const starts = targets.flatMap((id, line) => {
    const { next } = pastIdle(flow, id, (one) => skipped(one, project));
    return next && next.id !== stage.id ? [{ start: next, line }] : [];
  });
  if (!starts.length) return null;
  const fork = { task, project, flow, stage };
  let children: Task[];
  try {
    children = createChildren(task, stage.name, starts.map(({ start }) => ({ title: `${task.title}${BRANCH_TITLE_SEPARATOR}${start.name}`, description: task.description, pipeline_id: task.pipeline_id, author: stage.name })));
  } catch (e) { if (e instanceof ChildrenRefused) return holds(e.message); throw e; }
  const spawn: Spawned[] = [];
  for (const [at, child] of children.entries()) { const start = starts[at]; if (start) spawn.push(await laid(fork, child, start)); }
  setTask(task.id, { pending_input: inputLeft(task.id, task.pending_input), activity: m().joinStarted(stage.name, spawn.length) }, false);
  addEvent(task.id, 'system', 'dock', m().forkStarted(stage.name, spawn.map(({ child }) => child.title).join(', ')));
  announce('forkStarted', { taskId: task.id, step: stage.name, branches: spawn.length });
  return later(task.id, () => begin(flow, spawn));
}

function throughOne(task: Task, last: FlowStep | undefined): Branch[] {
  const output = outputOf(last);
  return last ? [{ label: last.name, state: BRANCH_STATE.arrived, by: last.outcome ?? PASS, returned: false, step: last.name, text: (task.pending_input.trim() || textOf(output, last.note)).slice(0, BRANCH_TEXT_CHARS), output, task: task.id, branch: null, own: false, spent: { tokens_in: 0, tokens_out: 0 } }] : [];
}

export async function joinStep(task: Task, project: Project, stage: Stage): Promise<StepResult> {
  forgetMissed(task.id);
  const flow = flowOf(task);
  if (!flow) return holds(m().pipelineMissing);
  const children = thisStep(task).filter((one) => laneOf(one)?.join === stage.id);
  if (!children.length) {
    const last = doneSteps(task).at(-1);
    const from = last ? { node: last.node_id, on: last.outcome ?? '' } : { node: START, on: PASS };
    const targets = linesFrom(flow.edges, from.node, from.on);
    const forks = targets.length > 1 && joinFor(flow, from.node, from.on, isJoin) === stage.id;
    const started = forks ? await forked(task, project, flow, stage, targets) : null;
    return started ?? settled(task, project, stage, forks ? [] : throughOne(task, last));
  }
  const branches = children.sort((a, b) => (laneOf(a)?.line ?? 0) - (laneOf(b)?.line ?? 0)).map((one) => branchOf(one, returningIn(flow)));
  const verdict = joinVerdict(branches.map(endOf), joinRules(stage.settings));
  if (verdict === JOIN_VERDICT.wait) {
    setTask(task.id, { activity: m().joinWaits(stage.name, branches.filter((one) => one.state !== BRANCH_STATE.live).length, branches.length) }, false);
    return later(task.id);
  }
  stopRest(children);
  return settled(task, project, stage, branches.map((one) => (one.state === BRANCH_STATE.live ? { ...one, state: BRANCH_STATE.stopped } : one)));
}
