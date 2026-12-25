import { onPersonStage } from '../people/waiting.js';
import { stepCommitWriter } from './commitMessage.js';
import { NO_ANSWER } from '../shapes/outcomes.shared.js';
import { ERROR_OUTCOME } from '../shapes/outcomes.shared.js';
import { PERFORMER, byDock, byHuman } from '../shapes/performers.shared.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { priorityRank, projectProperties, taskProps } from '../fields/properties.js';
import { stepRun } from './stepRegistry.js';
import { ends, holds, waits, RESULT, type Ended, type Held, type StepResult } from '../shapes/stepResult.shared.js';
import { chainEdges, delivers, readingRoute, recordsEvidence, skipped, standardRoute, watchingRoute, stepType, PASS, authorType, standardType, type Performer, type StepType } from './steps.js';
import { performedFor } from './stepPerformer.js';
import { agentMaxLoops, ownStepSlots } from '../settings/config.js';
import { emptyOutcome } from './runtools.js';
import { handleAgentEvent } from '../agents/adapters/types.js';
import { watchOf, claimWaiting, addEvent, addTaskSpent, inputAdded, releaseRun, stillHeld, runningTasks, endRunRow, NO_RUN, getAgent, getProject, getTask, listAgents, listProjects, listTasks, claimTask, moveTask, pullsOfTask, newId, noLayout, noteReport, readyTasks, taskBrief, taskReport, taskTouched, waitsFor, END, setTask, START, LIFTED_BY, liftProblemsOfConnection, openProblemWith, type RunFailed, type Agent, type Pipeline, type Project, type Stage, type Task } from '../db.js';
import { STEP } from '../shapes/steps.shared.js';
import { QUEUE_OVERLAPS, sharedPaths, touchedPaths } from '../shapes/touched.shared.js';
import { queueWaitText, type QueueWait, type QueueWaitKind } from '../shapes/queueWait.shared.js';
import { collectScreenshots } from './browser.js';
import { ConnectionLimited, ConnectionRefused, limitLiftsAt } from '../agents/connections.js';
import { openingLine, setTaskPulse } from '../agents/pulse.js';
import { runSpend } from '../agents/runSpend.js';
import { arrive, arrivesAt } from './joinStep.js';
import { m } from '../platform/i18n.js';
import { watchCalls } from './callStep.js';
import { announce, when } from '../platform/lifecycle.js';
import { entryOf, lineFrom, moveBy, outcomeKind, stageAt, type Move } from './route.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, SECOND_MS } from '../platform/units.js';
import { flowOf, runEnds, stepBegins, stepEnds, stepFailed, stepSpent } from './flow.js';
import { Active, AgentRun, Place, holdOf, stopRun, track, untrack } from './agentRun.js';
import { pause, withStop } from '../platform/stopSignal.js';
import { conclude } from './agentEnd.js';
import { movesUp } from './researchModel.js';
import { stepSettled } from './evidence.js';
import { gateSettings, projectGateOf } from '../projects/projectGate.js';
import { CHECK_TIMEOUT_MS, policyOf } from './stepPolicy.js';
import { remember } from './forkedReview.js';
import { onAgentEvent } from './agentEvents.js';
import { readsOnly } from './agentLimits.js';
import { PlaceRefused } from './policy.js';
import { learnsFrom } from './stepBrief.js';
import { enterForSteps, PrepareFailed, startAgent, workplace } from './agentStart.js';
import { decisionsOf, noDecisions, type Decisions } from './decisions.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';
import type { Failure } from '../agents/providers.shared.js';
import type { Entered } from '../places/place.js';
import { openPlaceFor } from '../places/places.js';
import { present } from '../platform/present.shared.js';
import { joinOpenProblem, runFailedOf } from './systemProblems.js';
import { HOLDS_FORGOTTEN, noteHold } from './holdRepeats.js';
import { MEMORY_RECHECK_MS, machineNow, machineWait, noteMachineLoad, type Machine, type MachineTaken, type MachineWait } from './machineSlots.js';

export const stepErrorInput = (step: string, error: string) => `The previous step "${step}" failed with this error:\n${error}\n\nFind the cause and do what this step is for.`;

const sleeps = (task: Task) => !!task.wake && task.wake > Date.now();
const waitsHere = (task: Task) => task.status === 'running' && !!task.wake && task.run_token === NO_RUN;
const waitingHere = () => listProjects().flatMap((p) => runningTasks(p.id)).filter(waitsHere);
let wakeTimer: ReturnType<typeof setTimeout> | undefined;
const answerBy = (stage: Stage) => (stage.policy?.answer_hours ? Date.now() + stage.policy.answer_hours * HOUR_MS : null);
const awaitingAnswer = () => listTasks().filter((t) => t.status === 'review' && !!t.wake);
function noAnswers() {
  for (const task of awaitingAnswer().filter((t) => (t.wake ?? Infinity) <= Date.now())) {
    const project = getProject(task.project_id);
    const pipeline = project && routeIfAny(task);
    const stage = pipeline && stageAt(pipeline, task.stage_id);
    if (!project || !pipeline || !stage?.policy?.answer_hours) { setTask(task.id, { wake: null }, false); continue; }
    settle(task, { project, pipeline, stage, runId: null, token: NO_RUN }, ends(NO_ANSWER, { note: m().noAnswer(stage.name, stage.policy.answer_hours) }));
  }
}
function wakeAtNext() {
  clearTimeout(wakeTimer);
  const next = [...listProjects().flatMap((p) => readyTasks(p.id)).filter(sleeps), ...awaitingAnswer(), ...waitingHere().filter(sleeps)].map((t) => t.wake ?? 0).sort((a, b) => a - b)[0];
  if (next) wakeTimer = setTimeout(tick, Math.min(next - Date.now(), DAY_MS));
}

function stepTypeOf(task: Task): StepType | undefined {
  try {
    const pipeline = routeOf(task);
    const stage = task.status === 'running' ? stageAt(pipeline, task.stage_id) : stepFor(task, pipeline);
    return stage && stepType(stage.kind);
  } catch { return undefined; }
}
const workOf = (task: Task): Performer => stepTypeOf(task)?.performer || PERFORMER.agent;
const checksOf = (task: Task): boolean => stepTypeOf(task)?.runsChecks === true;
const placesFor = (project: Project): Record<Performer, number> => ({ agent: project.slots, dock: ownStepSlots(), human: Infinity });

function aloneAt(task: Task, running: boolean): string[] {
  try {
    const pipeline = routeOf(task);
    const stage = running ? stageAt(pipeline, task.stage_id) : stepFor(task, pipeline);
    return stage?.policy?.alone ? [stage.name] : [];
  } catch { return []; }
}

interface Seat { project: Project; places: Record<Performer, number>; taken: Record<Performer, number>; checks: number; held: Set<string> }
interface Gate { machine: Machine; taken: MachineTaken; waitsForMemory: number }
let memoryTimer: ReturnType<typeof setTimeout> | undefined;

function seatOf(project: Project): Seat {
  const taken: Record<Performer, number> = { agent: 0, dock: 0, human: 0 };
  const running = runningTasks(project.id);
  const busy = running.filter((one) => !waitsHere(one));
  for (const t of busy) taken[workOf(t)] += 1;
  return { project, places: placesFor(project), taken, checks: busy.filter(checksOf).length, held: new Set(running.flatMap((t) => aloneAt(t, true))) };
}

const machineLabels = () => [m().waitsForMemory, m().waitsForMachine];
function waitForMachine(task: Task, wait: MachineWait, gate: Gate) {
  const forPlace = wait === 'slots' || wait === 'checks';
  if (!forPlace) gate.waitsForMemory += 1;
  const label = forPlace ? m().waitsForMachine : m().waitsForMemory;
  if (task.activity === label) return;
  setTask(task.id, { activity: label }, false);
  const { machine } = gate;
  say(task.id, null, wait === 'slots' ? m().waitsForMachineLine(machine.slots.agent) : wait === 'checks' ? m().waitsForChecksLine(machine.checks) : wait === 'memory' ? m().waitsForMemoryLine(machine.free ?? 0, machine.floor) : m().memoryUnknown);
}

function roomWhy(task: Task, work: Performer, seat: Seat, gate: Gate): QueueWaitKind | null {
  if (seat.taken[work] + 1 > seat.places[work]) {
    if (machineLabels().includes(task.activity)) setTask(task.id, { activity: '' }, false);
    return 'slot';
  }
  const wait = work === PERFORMER.human ? null : machineWait(gate.machine, gate.taken, { work, checks: checksOf(task) });
  if (!wait) return null;
  waitForMachine(task, wait, gate);
  return wait === 'slots' || wait === 'checks' ? 'machine' : 'memory';
}
const roomFor = (task: Task, work: Performer, seat: Seat, gate: Gate): boolean => roomWhy(task, work, seat, gate) === null;

function seated(task: Task, work: Performer, seat: Seat, gate: Gate) {
  seat.taken[work] += 1;
  if (work !== PERFORMER.human) gate.taken[work] += 1;
  if (checksOf(task)) gate.taken.checks += 1;
}

function wakeHere(seat: Seat, gate: Gate) {
  for (const t of runningTasks(seat.project.id).filter((one) => waitsHere(one) && !sleeps(one))) {
    const work = workOf(t);
    if (!roomFor(t, work, seat, gate)) continue;
    const woken = claimWaiting(t.id);
    if (!woken) continue;
    seated(t, work, seat, gate);
    const stage = stageAt(routeIfAny(woken) ?? { stages: [] }, woken.stage_id);
    if (stage) addEvent(t.id, 'system', 'dock', m().wokeToCheck(stage.name));
    void runTask(woken, seat.project);
  }
}

const [QUEUE_APART] = QUEUE_OVERLAPS;
const pathsOfTask = (task: Task): string[] => touchedPaths(taskTouched(task), taskBrief(task).scope);
function runningMet(project: Project): (task: Task) => Task | undefined {
  if (project.queue_overlaps !== QUEUE_APART) return () => undefined;
  const running = runningTasks(project.id).map((one) => ({ one, paths: pathsOfTask(one) }));
  return (task) => { const mine = pathsOfTask(task); return running.find(({ paths }) => sharedPaths(mine, paths).length > 0)?.one; };
}
interface Queued { task: Task; seat: Seat; after: Task | undefined }
function queued(seats: Seat[]): Queued[] {
  const ranked = seats.flatMap((seat) => {
    const schema = projectProperties(seat.project);
    const met = runningMet(seat.project);
    return readyTasks(seat.project.id).filter((task) => !task.problem_id && !waitsFor(task).length && !sleeps(task)).map((task) => ({ task, seat, rank: priorityRank(schema, taskProps(task)), after: met(task) }));
  });
  const apart = (one: { after: Task | undefined }) => (one.after ? 1 : 0);
  return ranked.sort((a, b) => a.rank - b.rank || apart(a) - apart(b) || a.task.updated - b.task.updated);
}

function noteWait(task: Task, kind: QueueWaitKind | null, after: Task | undefined): void {
  if (!kind) return;
  const wait: QueueWait = after ? { kind: kind === 'needs' ? kind : 'overlap', task_id: after.id, title: after.title } : { kind };
  const said = queueWaitText(wait);
  if (task.waits_on !== said) setTask(task.id, { waits_on: said }, false);
}
function noteNeeds(seats: Seat[]): void {
  for (const seat of seats) for (const task of readyTasks(seat.project.id)) {
    const [first] = waitsFor(task);
    if (first) noteWait(task, 'needs', first);
  }
}

function startIfRoom(t: Task, seat: Seat, gate: Gate): QueueWaitKind | null {
  const alone = aloneAt(t, false);
  if (alone.some((name) => seat.held.has(name))) return 'alone';
  const work = workOf(t);
  const full = roomWhy(t, work, seat, gate);
  if (full) return full;
  const claimed = claimTask(t.id, m().preparingWorktree);
  if (!claimed) return null;
  seated(t, work, seat, gate);
  for (const name of alone) seat.held.add(name);
  void runTask(claimed, seat.project);
  return null;
}

function recheckMemory(waiting: boolean) {
  clearTimeout(memoryTimer);
  memoryTimer = waiting ? setTimeout(tick, MEMORY_RECHECK_MS) : undefined;
}

export function tick() {
  noAnswers();
  wakeAtNext();
  const seats = listProjects().map(seatOf);
  const gate: Gate = { machine: machineNow(), taken: { agent: 0, dock: 0, checks: 0 }, waitsForMemory: 0 };
  for (const seat of seats) { gate.taken.agent += seat.taken.agent; gate.taken.dock += seat.taken.dock; gate.taken.checks += seat.checks; }
  for (const seat of seats) wakeHere(seat, gate);
  for (const { task, seat, after } of queued(seats)) noteWait(task, startIfRoom(task, seat, gate), after);
  noteNeeds(seats);
  noteMachineLoad(gate.taken, gate.waitsForMemory);
  recheckMemory(gate.waitsForMemory > 0);
}

function routeOf(task: Task): Pipeline {
  if (task.pipeline_id) {
    const pipeline = flowOf(task);
    if (!pipeline?.stages.length) throw new Error(m().pipelineMissing);
    return performedFor(pipeline, task);
  }
  const agent = getAgent(task.agent_id) ?? listAgents()[0];
  if (!agent) throw new Error(m().noAgents);
  const delivery = pullsOfTask(task.id).some((pull) => pull.origin === 'taken') ? standardType('pull-delivery') : undefined;
  const watch = delivery && watchOf(task.id) ? stepType(STEP.watch) : undefined;
  const settings = gateSettings(projectGateOf(getProject(task.project_id)?.gate ?? ''));
  const built = agentRoute(agent, { answers: !!task.called_by, delivery, watch });
  const stages = built.map((stage) => (byHuman(stepType(stage.kind)) && Object.keys(settings).length ? { ...stage, settings: { ...stage.settings, ...settings } } : stage));
  return { id: '', name: '', purpose: '', stages, edges: chainEdges(stages), max_loops: agentMaxLoops(), created: 0, layout: noLayout(), published_id: null, inputs: null };
}

export function agentRoute(agent: Pick<Agent, 'id' | 'name' | 'read_only'>, route: { answers?: boolean; delivery?: StepType | undefined; watch?: StepType | undefined } = {}): Stage[] {
  const solo = [{ id: '$agent', name: agent.name, agent_id: agent.id, kind: authorType() }];
  const reads = agent.read_only === 1;
  if (!reads && route.delivery && route.watch) return watchingRoute(solo, route.delivery, route.watch, m().stepNames);
  const ids = reads ? ['$human'] : route.delivery ? ['$check', '$human', '$delivery'] : ['$check', '$sync', '$human', '$delivery'];
  const next = () => present(ids.shift(), 'step id');
  if (reads && route.answers) return solo;
  return reads ? readingRoute(solo, next, m().stepNames) : standardRoute(solo, next, m().stepNames, route.delivery);
}

export function skipsDelivery(task: Task): boolean {
  if (!task.branch) return false;
  try { return routeOf(task).stages.some(delivers); } catch { return false; }
}

export function personSteps(task: Task): Stage[] {
  try { return routeOf(task).stages.filter((stage) => byHuman(stepType(stage.kind))); } catch { return []; }
}

export function routeIfAny(task: Task): Pipeline | undefined {
  if (task.pipeline_id) { const flow = flowOf(task); return flow && performedFor(flow, task); }
  return task.stage_id && (getAgent(task.agent_id) ?? listAgents()[0]) ? routeOf(task) : undefined;
}

function stepFor(task: Task, pipeline: Pipeline): Stage {
  const stage = entryOf(pipeline, task.stage_id);
  if (!stage) throw new Error(m().startNotConnected);
  return stage;
}
function enter(task: Task, pipeline: Pipeline): Stage {
  const stage = stepFor(task, pipeline);
  if (stage.id !== task.stage_id) setTask(task.id, { stage_id: stage.id, loops: 0 }, false);
  if (!stepType(stage.kind)) throw new Error(m().unknownStep(stage.name, stage.kind));
  return stage;
}

const late = (taskId: string, at: Pick<Place, 'stage' | 'runId'>) => say(taskId, at.runId, m().lateResult(at.stage.name));
interface Stop { text: string; step: 'failed' | 'stopped'; why: string; unstarted?: boolean }
const stopped = (taskId: string, at: Pick<Place, 'stage' | 'token' | 'runId'>, stop: Stop) => {
  if (!stillHeld(taskId, holdOf(at))) { late(taskId, at); return; }
  releaseRun(taskId, at.token);
  addEvent(taskId, 'system', 'dock', stop.text, { runId: at.runId });
  noteReport(taskId, { held: { ts: Date.now(), text: stop.text, ...(stop.unstarted ? { unstarted: true } : {}) } });
  stepEnds(taskId, { status: stop.step, note: stop.text });
  noteHold(taskId, at.stage.id, stop.text);
  moveTask(taskId, stop.why, { status: 'blocked', activity: '' });
  announce('taskFailed', { taskId, reason: stop.text });
};
const blocked = (taskId: string, at: Pick<Place, 'stage' | 'token' | 'runId'>, e: unknown) => stopped(taskId, at, { text: m().runFailed(e instanceof Error ? e.message : String(e)), step: 'failed', why: m().whyFailed });
const notStarted = (taskId: string, at: Pick<Place, 'stage' | 'token' | 'runId'>, reason: string) => stopped(taskId, at, { text: m().didNotStart(reason), step: 'stopped', why: m().whyNotStarted, unstarted: true });

const budgetStopped = (taskId: string, at: Pick<Place, 'stage' | 'token' | 'runId'>, reason: string) => stopped(taskId, at, { text: m().budgetStopped(at.stage.name, reason), step: 'stopped', why: m().whyBudgetStopped });

type Outcome = Ended;

export function stepsAhead(task: Task, project: Project): Stage[] {
  const pipeline = routeIfAny(task);
  const ahead: Stage[] = [];
  const current = pipeline && stageAt(pipeline, task.stage_id);
  if (current && !byHuman(stepType(current.kind))) return ahead;
  let at = pipeline ? lineFrom(pipeline.edges, task.stage_id ?? START, PASS) : undefined;
  for (let hops = 0; pipeline && at && at !== END && hops < pipeline.stages.length; hops++) {
    const stage = stageAt(pipeline, at);
    if (stage && !skipped(stage, project)) ahead.push(stage);
    if (stage && byHuman(stepType(stage.kind))) break;
    at = lineFrom(pipeline.edges, at, PASS);
  }
  return ahead;
}

watchCalls(() => tick(), (taskId) => stopRun(taskId));
when('queueChanged', () => tick());

const noteOf = (result: object): string => ('note' in result && typeof result.note === 'string' ? result.note : '');

async function stepPlace(task: Task, { project, stage }: Place, inWorktree: boolean): Promise<Entered | null> {
  if (!inWorktree && !task.worktree) return null;
  const opened = await openPlaceFor(task, stage, null, project);
  if (inWorktree && !task.worktree) setTask(task.id, await workplace(project, task, opened), false);
  const now = getTask(task.id) ?? task;
  return now.worktree ? enterForSteps(opened, project, now, now.worktree, now.branch) : null;
}

async function runDock(taskId: string, at: Place, fresh = false) {
  const { project, pipeline, stage } = at;
  const state: Active = { abort: new AbortController(), runId: newId(), detached: false, timedOut: false };
  track(taskId, state);
  try {
    const step = stepRun(stage.kind);
    const task = getTask(taskId);
    if (!task) return;
    if (!step) throw new Error(m().unknownStep(stage.name, stage.kind));
    stepBegins(task, pipeline, stage, '', fresh);
    const timeoutMs = policyOf(stage).timeoutMs || CHECK_TIMEOUT_MS;
    const signal = state.abort.signal;
    const result = await withStop(signal, async () => {
      const placed = await stepPlace(task, at, step.inWorktree === true);
      const made = await tried(taskId, at, state, () => step.run({ task: getTask(taskId) ?? task, project, stage, timeoutMs, signal, ...(placed ? { at: placed.at } : {}) })).finally(() => placed?.close());
      if (!state.detached && !stepType(stage.kind)?.readOnly) await stepSettled(taskId, project, stepCommitWriter({ projectId: project.id, taskId, title: task.title, step: stage.name, summary: noteOf(made) }));
      return made;
    });
    if (state.detached) { stepEnds(taskId, { status: 'stopped' }); return; }
    settle(getTask(taskId) ?? task, at, hasFailed(stage, result) ? goesOn(stage, result.note ?? '') ?? result : result);
  } catch (e) {
    if (state.detached) { stepEnds(taskId, { status: 'stopped' }); return; }
    const now = getTask(taskId);
    if (e instanceof PrepareFailed && e.held && now) { settle(now, at, e.held); return; }
    const on = goesOn(stage, e instanceof Error ? e.message : String(e), true);
    if (on && now) settle(now, at, on); else blocked(taskId, at, e);
  } finally { untrack(taskId, state); }
}

const hasFailed = (stage: Stage, result: StepResult): result is Outcome => 'outcome' in result && outcomeKind(stage, result.outcome)?.failure === true;
function goesOn(stage: Stage, error: string, crashed = false): StepResult | null {
  if (stage.policy?.on_fail === 'pass') return ends(PASS, { note: m().stepFailedGoesOn(stage.name, error) });
  if (crashed && stage.policy?.on_fail === ERROR_OUTCOME) return ends(ERROR_OUTCOME, { note: m().stepFailedToError(stage.name, error), input: stepErrorInput(stage.name, error) });
  return null;
}

async function waitsToRetry(taskId: string, at: Place, state: Active): Promise<boolean> {
  const { tries, waitMs } = policyOf(at.stage);
  if (tries <= 1 || state.detached) return false;
  const made = stepFailed(taskId);
  if (made >= tries) return false;
  say(taskId, null, m().stepRetry(at.stage.name, made + 1, tries, waitMs / SECOND_MS));
  if (waitMs) await pause(waitMs, state.abort.signal);
  return !state.detached && stillHeld(taskId, holdOf(at));
}

async function tried(taskId: string, at: Place, state: Active, once: () => Promise<StepResult>): Promise<StepResult> {
  for (;;) {
    let result: StepResult | undefined;
    let broke: unknown;
    try { result = await once(); } catch (e) { broke = e; }
    const failed = !result || hasFailed(at.stage, result);
    if (failed && (await waitsToRetry(taskId, at, state))) continue;
    if (result) return result;
    throw broke;
  }
}

const say = (taskId: string, runId: string | null, text: string) => addEvent(taskId, 'system', 'dock', text, { runId });

function hold(taskId: string, at: Pick<Place, 'stage' | 'runId'>, held: Omit<Held, 'kind'>) {
  const { text, question, asks = [], turns, conflict } = held;
  say(taskId, at.runId, text);
  noteReport(taskId, { held: { ts: Date.now(), text, ...(question ? { question } : {}), ...(asks.length ? { asks } : {}), ...(turns ? { turns } : {}), ...(conflict ? { conflict } : {}) } });
  noteHold(taskId, at.stage.id, text);
  moveTask(taskId, question ? m().whyAsks : turns ? m().whyTurns : m().whyHeld, { status: 'review', activity: '' });
  announce('waitsForPerson', { taskId });
}

function handOver(task: Task, at: Place, result: Outcome, next: Stage) {
  const { pipeline, stage, runId } = at;
  const kind = outcomeKind(stage, result.outcome);
  const loops = task.loops + (kind?.rework ? 1 : 0);
  const waitsForPerson = byHuman(stepType(next.kind));
  const moved = { stage_id: next.id, loops, activity: '', wake: null, ...(next.id === stage.id ? {} : HOLDS_FORGOTTEN), ...(result.input ? { pending_input: inputAdded(task.id, result.input) } : {}) };
  if (waitsForPerson) {
    say(task.id, runId, m().waitsForPerson(next.name));
    stepBegins(task, pipeline, next, '');
    moveTask(task.id, m().whyAtPerson(next.name), { ...moved, status: 'review', wake: answerBy(next) });
    announce('waitsForPerson', { taskId: task.id });
    return;
  }
  if (result.outcome === PASS) say(task.id, runId, m().stagePassed(stage.name, next.name));
  else if (kind?.rework) say(task.id, runId, m().sentBack(stage.name, next.name, loops, pipeline.max_loops));
  else if (!result.note) say(task.id, runId, m().stepOutcome(stage.name, result.outcome, next.name));
  moveTask(task.id, m().whyNextStep(next.name), { ...moved, status: 'ready' });
}

function settle(given: Task, at: Place, result: StepResult) {
  if (!stillHeld(given.id, holdOf(at))) { late(given.id, at); return; }
  releaseRun(given.id, at.token);
  const task = getTask(given.id) ?? given;
  switch (result.kind) {
    case RESULT.waits: setTask(task.id, { ...(result.stays ? {} : { status: 'ready' as const }), wake: result.until, activity: m().waitingUntil(at.stage.name, result.until) }); result.afterwards?.(); return;
    case RESULT.holds: stepEnds(task.id, { status: 'held', note: result.text }); hold(task.id, at, result); return;
    case RESULT.ends: settleEnded(task, at, result); return;
    default: { const never: never = result; return never; }
  }
}

function settleEnded(task: Task, at: Place, result: Ended) {
  const { project, pipeline, stage, runId } = at;
  stepEnds(task.id, { status: 'done', outcome: result.outcome, output: result.output, note: result.note });
  noteReport(task.id, { held: null });
  if (result.note) say(task.id, runId, result.note);
  const move = moveBy(pipeline, stage, result.outcome, task.loops, (step) => skipped(step, project));
  if (move.kind === 'done') { moveTask(task.id, m().whyRouteDone, { status: 'done', activity: '', stage_id: null }); finish(task.id); return; }
  if (move.kind === 'stuck') { hold(task.id, at, { text: [result.note, STUCK[move.why](stage.name, result.outcome, pipeline.max_loops)].filter(Boolean).join('\n'), ...(result.conflict ? { conflict: { ...result.conflict, tries: task.loops, back: lineFrom(pipeline.edges, stage.id, result.outcome) ?? '' } } : {}) }); return; }
  const next = move.kind === 'fork' ? move.join : move.next;
  if (arrivesAt(task, next)) { arrive(task, next, result.outcome, result.input); finish(task.id); return; }
  handOver(task, at, result, next);
}
const STUCK: Record<Extract<Move, { kind: 'stuck' }>['why'], (step: string, outcome: string, max: number) => string> = {
  noReworkLine: (step) => m().noReworkLine(step),
  noWayOut: (step, outcome) => m().noWayOut(step, outcome),
  loopsExhausted: (step, _outcome, max) => m().loopsExhausted(step, max),
};

function finish(taskId: string) {
  setTask(taskId, HOLDS_FORGOTTEN, false);
  runEnds(taskId, 'done');
  announce('runOver', { taskId, how: 'done' });
}

function personStepOf(task: Task) {
  const project = getProject(task.project_id);
  const route = project && routeIfAny(task);
  const stage = route && stageAt(route, task.stage_id);
  return project && route && stage && byHuman(stepType(stage.kind)) ? { project, pipeline: route, stage } : null;
}
function nothingToDeliver(task: Task): boolean {
  const held = taskReport(task).held;
  return !!held && !held.question && !task.branch && !task.worktree;
}
export const awaitsDecision = (task: Task): boolean => task.status === 'review' && (personStepOf(task) !== null || nothingToDeliver(task));

export function accept(task: Task, values?: Record<string, unknown>) {
  if (!awaitsDecision(task)) throw new Error(m().notAtPersonStep);
  const at = personStepOf(task);
  const output = values ? { output: values } : {};
  if (at) settle(task, { ...at, runId: null, token: NO_RUN }, ends(PASS, output));
  else { stepEnds(task.id, { status: 'done', outcome: PASS, ...output }); setTask(task.id, { status: 'done', activity: '' }); finish(task.id); }
  tick();
}


export function personStage(task: Task): Stage | null {
  const route = routeIfAny(task);
  const stage = route && stageAt(route, task.stage_id);
  return stage && byHuman(stepType(stage.kind)) ? stage : null;
}

onPersonStage(personStage);

export function decisionForm(task: Task): Record<string, unknown> | null {
  const stage = personStage(task);
  return stage ? readJson(stage.settings?.form ?? '', z.record(z.string(), z.unknown()).nullable(), null) : null;
}

async function runTask(task: Task, project: Project) {
  try { await runClaimed(task, project); }
  finally { releaseRun(task.id, task.run_token); }
  tick();
}

function failedToEnter(task: Task, e: unknown) {
  if (!stillHeld(task.id, { token: task.run_token, stage_id: task.stage_id })) return;
  releaseRun(task.id, task.run_token);
  const text = m().runFailed(e instanceof Error ? e.message : String(e));
  addEvent(task.id, 'system', 'dock', text);
  noteReport(task.id, { held: { ts: Date.now(), text } });
  moveTask(task.id, m().whyFailed, { status: 'blocked', activity: '' });
  announce('taskFailed', { taskId: task.id, reason: text });
}

async function runClaimed(task: Task, project: Project) {
  let pipeline: Pipeline;
  let stage: Stage;
  try { pipeline = routeOf(task); stage = enter(task, pipeline); }
  catch (e) { failedToEnter(task, e); return; }
  const at: Place = { project, pipeline, stage, runId: null, token: task.run_token };
  const type = present(stepType(stage.kind), 'step type');
  const fresh = !task.stage_id;
  if (byDock(type)) { await runDock(task.id, at, fresh); return; }
  stepBegins(task, pipeline, stage, task.pending_input.trim(), fresh);
  if (byHuman(type)) {
    if (!stillHeld(task.id, holdOf(at))) return;
    releaseRun(task.id, at.token);
    moveTask(task.id, m().whyAtPerson(stage.name), { status: 'review', activity: '', wake: answerBy(stage) });
    announce('waitsForPerson', { taskId: task.id });
    return;
  }
  await runAgent(task, at, type);
}

function announceRunOver(run: AgentRun) {
  announce('agentRunOver', { taskId: run.task.id, calls: run.called, readOnly: readsOnly(run), learns: learnsFrom(run.at.stage), ok: run.ok && !run.state.detached, saved: run.outcome.saved.length > 0 });
}

async function decisionsFor(task: Task, at: Place, type: StepType): Promise<Decisions | null | undefined> {
  if (!recordsEvidence(type.id, EVIDENCE_KIND.decisions)) return undefined;
  try {
    const decisions = await decisionsOf(at.project, task, at.stage);
    if (decisions.given.length) { if (decisions.left) say(task.id, null, m().decisionsLeftOut(decisions.left)); return decisions; }
    settle(task, at, await noDecisions(task, at.project, at.stage));
  } catch (e) { blocked(task.id, at, e); }
  return null;
}

async function runAgent(task: Task, step: Omit<Place, 'runId'>, type: StepType) {
  const decisions = await decisionsFor(task, { ...step, runId: null }, type);
  if (decisions === null) return;
  const run = await agentRun(task, step, type, decisions);
  await afterRun(run);
}

const PREPARE_FAILURE: Failure = 'unknown';
function failedOf(run: AgentRun): RunFailed | null {
  if (run.state.detached || run.ok || run.limited) return null;
  return runFailedOf({ error: run.error, failure: run.failure, refused: run.refused, refusedFor: run.refusedFor, connectionId: run.connectionId ?? getAgent(run.at.stage.agent_id)?.connection_id ?? null });
}

async function agentRun(task: Task, step: Omit<Place, 'runId'>, type: StepType, decisions?: Decisions): Promise<AgentRun> {
  const runId = newId();
  const state: Active = { abort: new AbortController(), runId, detached: false, timedOut: false };
  const { timeoutMs } = policyOf(step.stage);
  const limit = timeoutMs ? setTimeout(() => { state.timedOut = true; state.abort.abort(); }, timeoutMs) : undefined;
  track(task.id, state);
  const run: AgentRun = { task, at: { ...step, runId }, type, state, pulse: null, spend: runSpend(''), ok: false, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: '', closeBridge: () => {}, calls: new Map(), called: 0, ...(decisions ? { decisions } : {}) };
  try {
    const started = await startAgent(run);
    run.connectionId = started.connectionId;
    for await (const ev of started.stream) handleAgentEvent(onAgentEvent, ev, { run, started });
    remember(run, started);
    if (started.port && !run.inPlace) collectScreenshots(task.id, run.worktree, run.browserWrote ?? []);
  } catch (e) {
    run.error = e instanceof Error ? e.message : String(e);
    if (e instanceof ConnectionLimited) run.limited = true;
    if (e instanceof ConnectionRefused || e instanceof PlaceRefused) run.refused = e.message;
    if (e instanceof ConnectionRefused) run.refusedFor = e.reason;
    if (e instanceof PrepareFailed) { run.failure = PREPARE_FAILURE; if (e.held) run.heldAtStart = e.held; }
  } finally {
    const spent = run.spend.total();
    const opening = openingLine(step.stage.name, run.pulse);
    if (opening) console.log(`duckdock run ${runId}: ${opening}`);
    setTaskPulse(task.id, null);
    clearTimeout(limit);
    if (state.timedOut) { run.ok = false; run.error = m().stepTimedOut(step.stage.name, timeoutMs / MINUTE_MS); }
    run.closeBridge();
    run.closePlace?.();
    untrack(task.id, state);
    run.failed = failedOf(run);
    endRunRow(runId, state.detached ? 'stopped' : run.ok ? 'ok' : 'error', spent, run.spend.model(), run.failed);
    addTaskSpent(task.id, spent);
    stepSpent(task.id, spent);
  }
  announceRunOver(run);
  return run;
}

async function limitLifts(run: AgentRun): Promise<number | null> {
  if (!run.limited) return null;
  await run.limitNoted?.catch(() => undefined);
  const agent = getAgent(run.at.stage.agent_id);
  return agent ? limitLiftsAt(agent) : null;
}

function workSettled(run: AgentRun): Promise<void> {
  const { task, at, outcome } = run;
  if (stepType(at.stage.kind)?.readOnly || readsOnly(run)) return Promise.resolve();
  return stepSettled(task.id, at.project, stepCommitWriter({ projectId: at.project.id, taskId: task.id, title: task.title, step: at.stage.name, summary: outcome.result?.summary ?? '' }));
}

const turnsHeld = (stage: string, turns: number, summary: string): string => [m().turnsUsedUp(stage, turns), summary ? m().turnsSummary(summary) : ''].filter(Boolean).join('\n\n');

function joinedProblem(task: Task, at: Place, failed: RunFailed): boolean {
  if (!failed.fingerprint || !openProblemWith(failed.fingerprint) || !stillHeld(task.id, holdOf(at))) return false;
  releaseRun(task.id, at.token);
  joinOpenProblem(task.id, failed.fingerprint);
  return true;
}
const announceFailed = (taskId: string, failed: RunFailed | null | undefined) => { if (failed?.fingerprint) announce('runFailed', { taskId, failure: failed.failure, error: failed.error, fingerprint: failed.fingerprint }); };

function endedUnstarted(now: Task, run: AgentRun): boolean {
  if (!run.ok && run.refused) notStarted(now.id, run.at, run.refused);
  else return false;
  return true;
}

function stoppedShort(now: Task, run: AgentRun): boolean {
  const { task, at } = run;
  if (run.parked && run.refusedFor === 'budget') { budgetStopped(task.id, at, run.parked); return true; }
  if (run.parked) { settle(now, at, holds(m().spendParked(at.stage.name, run.parked))); return true; }
  if (run.heldAtStart) { settle(now, at, run.heldAtStart); return true; }
  if (movesUp(now, run)) return true;
  if (!run.outOfTurns) return false;
  settle(now, at, { ...holds(turnsHeld(at.stage.name, run.outOfTurns, run.turnsSummary ?? '')), turns: run.outOfTurns });
  return true;
}

async function afterRun(run: AgentRun) {
  const { task, at, state } = run;
  const now = getTask(task.id);
  if (!now) return;
  if (state.detached) { stepEnds(task.id, { status: 'stopped' }); return; }
  if (stoppedShort(now, run)) return;
  if (run.ok && run.connectionId) liftProblemsOfConnection(run.connectionId, LIFTED_BY.run);
  if (run.failed && joinedProblem(now, at, run.failed)) return;
  announceFailed(task.id, run.failed);
  if (endedUnstarted(now, run)) return;
  if (!run.ok) {
    const lifts = await limitLifts(run);
    if (lifts) {
      say(task.id, state.runId, lifts > Date.now() ? m().limitWaits(at.stage.name, lifts) : m().limitSwitches(at.stage.name));
      settle(now, at, waits(lifts));
      return;
    }
    if (await waitsToRetry(task.id, at, state)) { await runAgent(getTask(task.id) ?? now, at, run.type); return; }
    const on = goesOn(at.stage, run.error, true);
    if (on) settle(now, at, on); else blocked(task.id, at, run.error);
    return;
  }
  await workSettled(run)
    .then(() => conclude(now, run))
    .then((result) => { if (result) settle(now, at, result); })
    .catch((e) => blocked(task.id, at, e));
}
