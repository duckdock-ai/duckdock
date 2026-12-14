import { NO_ANSWER } from '../shapes/outcomes.shared.js';
import { ERROR_OUTCOME } from '../shapes/outcomes.shared.js';
import { PERFORMER, byAgent, byDock, byHuman } from '../shapes/performers.shared.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { priorityRank, projectProperties, taskProps } from '../fields/properties.js';
import { stepRun } from './stepRegistry.js';
import { ends, holds, waits, RESULT, type Ended, type Held, type StepResult } from '../shapes/stepResult.shared.js';
import { chainEdges, delivers, withMembers, membersOf, readingRoute, standardRoute, stepType, PASS, authorType, type Performer, type StepType } from './steps.js';
import { agentMaxLoops, ownStepSlots } from '../settings/config.js';
import { emptyOutcome } from './runtools.js';
import { handleAgentEvent } from '../agents/adapters/types.js';
import { addEvent, addTaskSpent, inputAdded, inputLeft, releaseRun, stillHeld, runningTasks, endRunRow, NO_RUN, getAgent, getProject, getTask, listAgents, listProjects, listTasks, claimTask, moveTask, pullsOfTask, newId, noLayout, noteReport, readyTasks, taskReport, waitsFor, END, setTask, START, type Agent, type Pipeline, type Project, type Stage, type Task } from '../db.js';
import { STEP } from '../shapes/steps.shared.js';
import { collectScreenshots } from './browser.js';
import { ConnectionLimited, ConnectionRefused, limitLiftsAt } from '../agents/connections.js';
import { openingLine, setTaskPulse } from '../agents/pulse.js';
import type { Pulse } from '../agents/pulse.shared.js';
import { gate, joinOf, memberFailed, memberStopped, recordOf, JOINED, REWORK, type Joined, type MemberEnd } from './group.js';
import { markStepStart, stageAll } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { watchCalls } from './callStep.js';
import { announce, when } from '../platform/lifecycle.js';
import { entryOf, lineFrom, moveBy, outcomeKind, stageAt, type Move } from './route.js';
import { DAY_MS, HOUR_MS, MINUTE_MS, SECOND_MS } from '../platform/units.js';
import { flowOf, memberEnds, runEnds, stepBegins, stepEnds, stepFailed, stepSpent } from './flow.js';
import { Active, AgentRun, Part, Place, goAgain, holdOf, stopRun, track, untrack } from './agentRun.js';
import { pause, withStop } from '../platform/stopSignal.js';
import { conclude, judged } from './agentEnd.js';
import { stepSettled } from './evidence.js';
import { gateSettings, projectGateOf } from '../projects/projectGate.js';
import { CHECK_TIMEOUT_MS, policyOf } from './stepPolicy.js';
import { remember } from './forkedReview.js';
import { onAgentEvent } from './agentEvents.js';
import { heldForAsks, readsOnly } from './agentLimits.js';
import { PlaceRefused } from './policy.js';
import { learnsFrom } from './stepBrief.js';
import { startAgent, workplace } from './agentStart.js';
import { present } from '../platform/present.shared.js';

const sleeps = (task: Task) => !!task.wake && task.wake > Date.now();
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
  const next = [...listProjects().flatMap((p) => readyTasks(p.id)).filter(sleeps), ...awaitingAnswer()].map((t) => t.wake ?? 0).sort((a, b) => a - b)[0];
  if (next) wakeTimer = setTimeout(tick, Math.min(next - Date.now(), DAY_MS));
}

function weightOf(task: Task, places: Record<Performer, number>): number {
  try {
    const pipeline = routeOf(task);
    const stage = task.status === 'running' ? stageAt(pipeline, task.stage_id) : stepFor(task, pipeline);
    const agents = stage ? membersOf(stage).filter((x) => byAgent(stepType(x.kind))).length : 0;
    return Math.max(1, Math.min(agents, places.agent));
  } catch { return 1; }
}

function workOf(task: Task): Performer {
  try {
    const pipeline = routeOf(task);
    const stage = task.status === 'running' ? stageAt(pipeline, task.stage_id) : stepFor(task, pipeline);
    return (stage && stepType(stage.kind)?.performer) || PERFORMER.agent;
  } catch { return PERFORMER.agent; }
}
const placesFor = (project: Project): Record<Performer, number> => ({ agent: project.slots, dock: ownStepSlots(), human: Infinity });

function aloneAt(task: Task, running: boolean): string[] {
  try {
    const pipeline = routeOf(task);
    const stage = running ? stageAt(pipeline, task.stage_id) : stepFor(task, pipeline);
    return stage?.policy?.alone ? [stage.name] : [];
  } catch { return []; }
}

export const skipped = (stage: Stage, project: Project) => stage.policy?.off === true || stepRun(stage.kind)?.idle?.(project) === true;

export function tick() {
  noAnswers();
  wakeAtNext();
  for (const p of listProjects()) {
    const places = placesFor(p);
    const taken: Record<Performer, number> = { agent: 0, dock: 0, human: 0 };
    for (const t of runningTasks(p.id)) taken[workOf(t)] += weightOf(t, places);
    const schema = projectProperties(p);
    const waiting = readyTasks(p.id).filter((task) => !waitsFor(task).length && !sleeps(task)).map((task) => ({ task, rank: priorityRank(schema, taskProps(task)) })).sort((a, b) => a.rank - b.rank);
    const held = new Set(runningTasks(p.id).flatMap((t) => aloneAt(t, true)));
    for (const { task: t } of waiting) {
      const alone = aloneAt(t, false);
      if (alone.some((name) => held.has(name))) continue;
      const work = workOf(t);
      const weight = weightOf(t, places);
      if (taken[work] + weight > places[work]) continue;
      const claimed = claimTask(t.id, m().preparingWorktree);
      if (!claimed) continue;
      taken[work] += weight;
      for (const name of alone) held.add(name);
      void runTask(claimed, p);
    }
  }
}

function routeOf(task: Task): Pipeline {
  if (task.pipeline_id) {
    const pipeline = flowOf(task);
    if (!pipeline?.stages.length) throw new Error(m().pipelineMissing);
    return pipeline;
  }
  const agent = getAgent(task.agent_id) ?? listAgents()[0];
  if (!agent) throw new Error(m().noAgents);
  const delivery = pullsOfTask(task.id).some((pull) => pull.origin === 'taken') ? stepType(STEP.pull) : undefined;
  const settings = gateSettings(projectGateOf(getProject(task.project_id)?.gate ?? ''));
  const built = agentRoute(agent, { answers: !!task.called_by, delivery });
  const stages = built.map((stage) => (byHuman(stepType(stage.kind)) && Object.keys(settings).length ? { ...stage, settings: { ...stage.settings, ...settings } } : stage));
  return { id: '', name: '', purpose: '', stages, edges: chainEdges(stages), max_loops: agentMaxLoops(), created: 0, layout: noLayout(), published_id: null, inputs: null };
}

export function agentRoute(agent: Pick<Agent, 'id' | 'name' | 'read_only'>, route: { answers?: boolean; delivery?: StepType | undefined } = {}): Stage[] {
  const solo = [{ id: '$agent', name: agent.name, agent_id: agent.id, kind: authorType() }];
  const reads = agent.read_only === 1;
  const ids = reads ? ['$human'] : ['$check', '$human', '$delivery'];
  const next = () => present(ids.shift(), 'step id');
  if (reads && route.answers) return solo;
  return reads ? readingRoute(solo, next, m().stepNames) : standardRoute(solo, next, m().stepNames, route.delivery);
}

export function skipsDelivery(task: Task): boolean {
  if (!task.branch) return false;
  try { return withMembers(routeOf(task).stages).some(delivers); } catch { return false; }
}

export function routeIfAny(task: Task): Pipeline | undefined {
  if (task.pipeline_id) return flowOf(task);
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
const blocked = (taskId: string, at: Pick<Place, 'stage' | 'token' | 'runId'>, e: unknown) => {
  if (!stillHeld(taskId, holdOf(at))) { late(taskId, at); return; }
  releaseRun(taskId, at.token);
  const runId = at.runId;
  const text = m().runFailed(e instanceof Error ? e.message : String(e));
  addEvent(taskId, 'system', 'dock', text, { runId });
  noteReport(taskId, { held: { ts: Date.now(), text } });
  stepEnds(taskId, { status: 'failed', note: text });
  moveTask(taskId, m().whyFailed, { status: 'blocked', activity: '' });
  announce('taskFailed', { taskId, reason: text });
};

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
      if (step.inWorktree && !task.worktree) setTask(taskId, await workplace(project, task), false);
      const made = await tried(taskId, at, state, () => step.run({ task: getTask(taskId) ?? task, project, stage, timeoutMs, signal }));
      if (!state.detached && !stepType(stage.kind)?.readOnly) await stepSettled(taskId, project, task.title);
      return made;
    });
    if (state.detached) { stepEnds(taskId, { status: 'stopped' }); return; }
    settle(getTask(taskId) ?? task, at, hasFailed(stage, result) ? goesOn(stage, result.note ?? '') ?? result : result);
  } catch (e) {
    if (state.detached) { stepEnds(taskId, { status: 'stopped' }); return; }
    const on = goesOn(stage, e instanceof Error ? e.message : String(e), true);
    const now = getTask(taskId);
    if (on && now) settle(now, at, on); else blocked(taskId, at, e);
  } finally { untrack(taskId, state); }
}

const hasFailed = (stage: Stage, result: StepResult): result is Outcome => 'outcome' in result && outcomeKind(stage, result.outcome)?.failure === true;
function goesOn(stage: Stage, error: string, crashed = false): StepResult | null {
  if (stage.policy?.on_fail === 'pass') return ends(PASS, { note: m().stepFailedGoesOn(stage.name, error) });
  if (crashed && stage.policy?.on_fail === ERROR_OUTCOME) return ends(ERROR_OUTCOME, { note: m().stepFailedToError(stage.name, error), input: m().stepErrorInput(stage.name, error) });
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

function hold(taskId: string, runId: string | null, held: Omit<Held, 'kind'>) {
  const { text, question, asks = [], turns } = held;
  say(taskId, runId, text);
  noteReport(taskId, { held: { ts: Date.now(), text, ...(question ? { question } : {}), ...(asks.length ? { asks } : {}), ...(turns ? { turns } : {}) } });
  moveTask(taskId, question ? m().whyAsks : turns ? m().whyTurns : m().whyHeld, { status: 'review', activity: '' });
  announce('waitsForPerson', { taskId });
}

function handOver(task: Task, at: Place, result: Outcome, next: Stage) {
  const { pipeline, stage, runId } = at;
  const kind = outcomeKind(stage, result.outcome);
  const loops = task.loops + (kind?.rework ? 1 : 0);
  const waitsForPerson = byHuman(stepType(next.kind));
  const moved = { stage_id: next.id, loops, activity: '', wake: null, ...(result.input ? { pending_input: inputAdded(task.id, result.input) } : {}) };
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
    case RESULT.waits: setTask(task.id, { status: 'ready', wake: result.until, activity: m().waitingUntil(at.stage.name, result.until) }); result.afterwards?.(); return;
    case RESULT.holds: stepEnds(task.id, { status: 'held', note: result.text }); hold(task.id, at.runId, result); return;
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
  if (move.kind === 'stuck') { hold(task.id, runId, { text: STUCK[move.why](stage.name, result.outcome, pipeline.max_loops) }); return; }
  handOver(task, at, result, move.next);
}
const STUCK: Record<Extract<Move, { kind: 'stuck' }>['why'], (step: string, outcome: string, max: number) => string> = {
  noReworkLine: (step) => m().noReworkLine(step),
  noWayOut: (step, outcome) => m().noWayOut(step, outcome),
  loopsExhausted: (step, _outcome, max) => m().loopsExhausted(step, max),
};

function finish(taskId: string) {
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

const tokensOf = (pulse: Pulse | null | undefined) => ({ tokens_in: pulse?.input ?? 0, tokens_out: pulse?.tokens ?? 0, cache_read: pulse?.cacheRead ?? 0, cache_write: pulse?.cacheWrite ?? 0, cache_write_hour: pulse?.cacheWriteHour ?? 0 });

export function personStage(task: Task): Stage | null {
  const route = routeIfAny(task);
  const stage = route && stageAt(route, task.stage_id);
  return stage && byHuman(stepType(stage.kind)) ? stage : null;
}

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
  if (type.group) { await runGroup(task, at, fresh).catch((e) => blocked(task.id, at, e)); return; }
  if (byDock(type)) { await runDock(task.id, at, fresh); return; }
  stepBegins(task, pipeline, stage, task.pending_input.trim(), fresh);
  if (byHuman(type)) {
    if (!stillHeld(task.id, holdOf(at))) return;
    releaseRun(task.id, at.token);
    moveTask(task.id, m().whyAtPerson(stage.name), { status: 'review', activity: '', wake: answerBy(stage) });
    return;
  }
  await runAgent(task, at, type);
}

function announceRunOver(run: AgentRun) {
  if (run.part) return;
  announce('agentRunOver', { taskId: run.task.id, calls: run.called, readOnly: readsOnly(run), learns: learnsFrom(run.at.stage), ok: run.ok && !run.state.detached, saved: run.outcome.saved.length > 0 });
}

async function runAgent(task: Task, step: Omit<Place, 'runId'>, type: StepType) {
  const run = await agentRun(task, step, type);
  await afterRun(run);
}

async function agentRun(task: Task, step: Omit<Place, 'runId'>, type: StepType, part?: Part): Promise<AgentRun> {
  const runId = newId();
  const state: Active = { abort: new AbortController(), runId, detached: false, timedOut: false };
  const { timeoutMs } = policyOf(step.stage);
  const limit = timeoutMs ? setTimeout(() => { state.timedOut = true; state.abort.abort(); }, timeoutMs) : undefined;
  track(task.id, state);
  const run: AgentRun = { task, at: { ...step, runId }, type, state, pulse: null, ...(part ? { part } : {}), ok: false, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: '', closeBridge: () => {}, calls: new Map(), called: 0 };
  try {
    const started = await startAgent(run);
    for await (const ev of started.stream) handleAgentEvent(onAgentEvent, ev, { run, started });
    remember(run, started);
    if (started.port && !run.inPlace) await collectScreenshots(task.id, run.worktree).catch(() => {});
  } catch (e) {
    run.error = e instanceof Error ? e.message : String(e);
    if (e instanceof ConnectionLimited) run.limited = true;
    if (e instanceof ConnectionRefused || e instanceof PlaceRefused) run.refused = e.message;
  } finally {
    const spent = tokensOf(run.pulse);
    const opening = openingLine(step.stage.name, run.pulse);
    if (opening) console.log(`duckdock run ${runId}: ${opening}`);
    if (!part) setTaskPulse(task.id, null);
    clearTimeout(limit);
    if (state.timedOut) { run.ok = false; run.error = m().stepTimedOut(step.stage.name, timeoutMs / MINUTE_MS); }
    run.closeBridge();
    untrack(task.id, state);
    endRunRow(runId, state.detached ? 'stopped' : run.ok ? 'ok' : 'error', spent);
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
  return stepSettled(task.id, at.project, outcome.result?.summary || task.title);
}

async function afterRun(run: AgentRun) {
  const { task, at, state } = run;
  const now = getTask(task.id);
  if (!now) return;
  if (state.detached) { stepEnds(task.id, { status: 'stopped' }); return; }
  if (run.outOfTurns) { settle(now, at, { ...holds(m().turnsUsedUp(at.stage.name, run.outOfTurns)), turns: run.outOfTurns }); return; }
  if (!run.ok && run.refused) { settle(now, at, holds(run.refused)); return; }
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

async function memberEnd(task: Task, at: Omit<Place, 'runId'>, part: Part): Promise<MemberEnd> {
  const { project, stage } = at;
  const type = stepType(stage.kind);
  const own = stepRun(stage.kind);
  if (!type?.together) return memberFailed(m().unknownStep(stage.name, stage.kind));
  if (own) {
    const state: Active = { abort: new AbortController(), runId: newId(), detached: false, timedOut: false };
    track(task.id, state);
    try {
      const { signal } = state.abort;
      const result = await withStop(signal, () => own.run({ task: getTask(task.id) ?? task, project, stage, timeoutMs: CHECK_TIMEOUT_MS, signal }));
      if (state.detached) return memberStopped();
      return result.kind === RESULT.waits ? memberFailed(m().unknownStep(stage.name, stage.kind)) : result;
    } finally { untrack(task.id, state); }
  }
  const run = await agentRun(task, at, type, part);
  if (run.state.detached) return memberStopped();
  if (run.outOfTurns) return holds(m().turnsUsedUp(stage.name, run.outOfTurns));
  if (!run.ok) return memberFailed(run.error);
  const asked = heldForAsks(run.outcome);
  if (asked) return asked;
  if (run.outcome.question) return holds(m().agentAsks(run.outcome.question), true);
  return judged(task, run);
}

async function runGroup(task: Task, at: Place, fresh: boolean) {
  const { project, pipeline, stage } = at;
  const members = membersOf(stage);
  const input = task.pending_input.trim();
  stepBegins(task, pipeline, stage, input, fresh);
  const { worktree, branch } = await workplace(project, task);
  await markStepStart(worktree, task.id);
  const part: Part = { input, base: await stageAll(project, worktree), pulses: new Map() };
  setTask(task.id, { worktree, branch, pending_input: inputLeft(task.id, task.pending_input), activity: m().groupRunning(stage.name, members.length) }, false);
  const lane = gate(project.slots);
  const through = (member: Stage, work: () => Promise<MemberEnd>) => (byAgent(stepType(member.kind)) ? lane(work) : work());
  const arrived = await Promise.all(members.map(async (member) => {
    const began = Date.now();
    const end = await through(member, () => memberEnd(task, { project, pipeline, stage: member, token: at.token }, part)).catch((e: unknown): MemberEnd => memberFailed(e instanceof Error ? e.message : String(e)));
    if (end.kind === RESULT.ends && end.note) say(task.id, null, end.note);
    memberEnds(task.id, member, began, { ...recordOf(end), input });
    return { stage: member, end };
  }));
  setTaskPulse(task.id, null);
  const now = getTask(task.id);
  const joined = joinOf(arrived);
  if (now) groupJoined({ now, at, stage }, joined);
}

interface GroupEnd { now: Task; at: Place; stage: Stage }
function settleAnswered(end: GroupEnd, result: StepResult) {
  if (end.now.pending_input.trim()) { if (!goAgain(end.now.id, end.at)) late(end.now.id, end.at); return; }
  settle(end.now, end.at, result);
}

function groupJoined(end: GroupEnd, joined: Joined) {
  switch (joined.kind) {
    case JOINED.stopped: stepEnds(end.now.id, { status: 'stopped' }); return;
    case JOINED.failed: blocked(end.now.id, end.at, joined.text); return;
    case JOINED.held: settle(end.now, end.at, holds(joined.text, joined.question, joined.asks)); return;
    case JOINED.passed: settleAnswered(end, ends(PASS)); return;
    case JOINED.rework: settleAnswered(end, ends(REWORK, { input: `${m().groupRemarks(end.stage.name)}\n\n${joined.remarks}` })); return;
    default: { const never: never = joined; return never; }
  }
}
