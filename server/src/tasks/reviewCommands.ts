import { mayDecide } from '../people/deciders.js';
import { DECIDER_SETTING } from '../shapes/decider.shared.js';
import { queueChanged } from '../platform/lifecycle.js';
import { z } from 'zod';
import { CommandError, define, isPerson, run, type Actor } from '../platform/command.js';
import { proposalAccept } from '../knowledge/proposals.js';
import { addEvent, confirmMemory, taskProposals, decisionsOfTask, decisionsSince, getAgent, getProject, getTask, inputAdded, movedBy, noteReport, pendingAccept, holdAccept, takeAccept, dueAccepts, nextAcceptAt, type PendingAccept, putHold, releaseHolds, setTask, taskPages, type Project, type Stage, type Task } from '../db.js';
import { DAY_MS, SECOND_MS } from '../platform/units.js';
import { parseJson } from '../platform/stored.js';
import { echoDecision } from '../people/attention.js';
import { flowOf, stepEnds } from '../flows/flow.js';
import { isAuthor, stepType } from '../flows/steps.js';
import { accept, awaitsDecision, decisionForm, personStage, stepsAhead } from '../flows/dispatcher.js';
import { checkedValues } from '../platform/fieldCheck.js';
import { m } from '../platform/i18n.js';
import { announce } from '../platform/bus.js';
import { dropTaskCopy, mergedState, snapshotWorktree, SNAPSHOT_DAYS, undoMerge, type Merged } from '../platform/git.js';
import { KEPT_BRANCH, KEPT_BRANCH_SETTING } from '../shapes/keptBranch.shared.js';
import { moveOf, signed } from './taskCommands.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { evidenceMoved } from '../flows/evidence.js';
import { gateOf, unmetOf, type Gate } from '../flows/gate.js';
import { logDecision } from './decisionLog.js';

const CHANGES = 'changes';
const SNAPSHOT = KEPT_BRANCH[1];
const OPEN = 'open';
const LOG_DAYS = 30;
const LOG_DAYS_MAX = 365;
const OVERRIDE_CHARS = 1000;
const WHY_CHARS = 300;
const unmetText = (gate: Gate): string => [...unmetOf(gate).map((check) => `${check.left} ${check.operator} ${check.right} (${check.value || '—'})`), ...gate.holds.map((hold) => m().heldBy(hold.by, hold.why))].join('; ');

function decided(id: string, actor: Actor) {
  if (!isPerson(actor) && actor.kind !== 'rule') throw new CommandError('forbidden', m().decisionIsPersons);
  const task = getTask(id);
  const project = task && getProject(task.project_id);
  if (!task || !project) throw new CommandError('not_found', m().taskNotFound);
  return { task, project };
}
function waiting(id: string, actor: Actor) {
  const { task, project } = decided(id, actor);
  if (task.status === 'running') throw new CommandError('conflict', m().agentStillRunning);
  if (!awaitsDecision(task)) throw new CommandError('conflict', m().notAtPersonStep);
  const stage = personStage(task);
  if (stage && !mayDecide(stage.settings?.[DECIDER_SETTING], actor)) throw new CommandError('forbidden', m().decisionNotYours(stage.name));
  return { task, project };
}

function approvedText(task: Task, ahead: string[], snapshot: boolean): string {
  if (ahead.length) return m().approvedThen(ahead.join(' → '));
  return task.branch && !snapshot ? m().approvedKept(task.branch) : m().approved;
}

async function keptAsSnapshot(task: Task, project: Project, steps: Stage[]): Promise<boolean> {
  if (steps.length || !task.branch || personStage(task)?.settings?.[KEPT_BRANCH_SETTING] !== SNAPSHOT) return false;
  await snapshotWorktree(project, task);
  await dropTaskCopy(project, task);
  setTask(task.id, { worktree: null, branch: null }, false);
  return true;
}

function acceptedLine(task: Task, project: Project, steps: Stage[], snapshot: boolean): { line: string; echo: boolean } {
  if (snapshot) return { line: m().decidedSnapshot(task.title, SNAPSHOT_DAYS), echo: true };
  const merge = steps.find((s) => stepType(s.kind)?.merges === true);
  if (merge) return { line: m().decidedApplying(task.title, merge.settings?.into?.trim() || project.base_branch), echo: false };
  if (steps.length) return { line: m().decidedThen(task.title, steps.map((s) => s.name).join(' → ')), echo: true };
  if (task.branch) return { line: m().decidedKept(task.title, task.branch), echo: true };
  return { line: m().decidedDone(task.title, taskPages(task.id).map((p) => p.title)), echo: true };
}

function landAsPerson(id: string, actor: Actor) {
  try { run(proposalAccept, { id }, actor); } catch (e) { if (!(e instanceof CommandError)) throw e; }
}

function confirmPagesOf(task: Task, actor: Actor) {
  if (!isPerson(actor) || task.branch) return;
  for (const proposal of taskProposals(task.id).filter((p) => p.status === OPEN)) landAsPerson(proposal.id, actor);
  for (const page of taskPages(task.id)) if (page.confirmed !== 1) confirmMemory(page.id);
}

function reworker(task: Task): string {
  const flow = task.pipeline_id ? flowOf(task) : undefined;
  const author = flow?.stages.find(isAuthor);
  const agent = getAgent(author ? author.agent_id : task.agent_id);
  return agent?.name ?? author?.name ?? m().theAgent;
}

const approveInput = z.object({
  id: z.string(),
  values: z.record(z.string(), z.unknown()).optional().describe('Answers to the form of the person step the task waits at, when it has one: field id to value.'),
  override: z.string().trim().max(OVERRIDE_CHARS).optional().describe('Why the person accepts although the decision criteria of the step are not met. Required when the step does not let an unmet task be accepted; recorded with the decision.'),
  why: z.string().trim().max(OVERRIDE_CHARS).optional().describe('Why the person accepts, in their words, when they give a reason. Kept as a decision record in the project knowledge.'),
});
type ApproveInput = z.infer<typeof approveInput>;
const person = z.object({ id: z.string(), name: z.string(), effects: z.array(z.enum(['read', 'write', 'destructive'])), manage: z.boolean() });
const heldActor = z.union([z.object({ kind: z.literal('operator'), person: person.optional() }), z.object({ kind: z.literal('external'), name: z.string(), person: person.optional() })]);

const ACCEPT_UNDO_SECONDS = 5;
export const ACCEPT_UNDO_MS = ACCEPT_UNDO_SECONDS * SECOND_MS;

function checkedAccept(input: ApproveInput, actor: Actor) {
  const { task, project } = waiting(input.id, actor);
  if (pendingAccept(task.id)) throw new CommandError('conflict', m().acceptPending);
  const gate = gateOf(task);
  const override = input.override ?? '';
  const held = gate.held;
  const missed = held || gate.state === 'unsatisfied';
  if (held && !override) throw new CommandError('conflict', m().gateHolds(unmetText(gate)));
  const form = decisionForm(task);
  const values = form ? checkedValues(form, input.values ?? {}) : undefined;
  return { task, project, gate, override, missed, values };
}

async function carryOutAccept(input: ApproveInput, actor: Actor): Promise<{ ok: true }> {
  await evidenceMoved(input.id, waiting(input.id, actor).project);
  const { task, project, gate, override, missed, values } = checkedAccept(input, actor);
  if (missed && override) addEvent(task.id, 'review', signed(actor), m().acceptedDespite(override, unmetText(gate)), { detail: JSON.stringify({ override, unmet: unmetOf(gate), holds: gate.holds }) });
  const steps = stepsAhead(task, project);
  const ahead = steps.map((s) => s.name);
  const snapshot = await keptAsSnapshot(task, project, steps);
  addEvent(task.id, 'review', signed(actor), approvedText(task, ahead, snapshot), { detail: JSON.stringify({ verdict: PASS }) });
  const decision = acceptedLine(task, project, steps, snapshot);
  noteReport(task.id, { decided: { ts: Date.now(), kind: 'accepted', text: decision.line, ...(missed && override ? { override } : {}) } });
  const overridden = missed && !!override;
  logDecision({ task, kind: actor.kind === 'rule' ? 'auto_accepted' : overridden ? 'overridden' : 'accepted', actor, why: overridden ? override : input.why ?? '', gate });
  releaseHolds(task.id);
  confirmPagesOf(task, actor);
  movedBy(task.id, moveOf(actor, m().whyAccepted), () => accept(task, values));
  if (decision.echo) echoDecision(getTask(task.id) ?? task, decision.line, !ahead.length);
  return { ok: true };
}

let acceptTimer: ReturnType<typeof setTimeout> | undefined;
export function wakeAccepts(): void {
  clearTimeout(acceptTimer);
  const next = nextAcceptAt();
  acceptTimer = next === null ? undefined : setTimeout(() => { void acceptDue(); }, Math.min(Math.max(next - Date.now(), 0), DAY_MS));
}

async function carryOutHeld(row: PendingAccept): Promise<void> {
  try {
    await carryOutAccept(parseJson(row.input, approveInput), parseJson(row.actor, heldActor));
  } catch (e) {
    if (!(e instanceof CommandError)) throw e;
    addEvent(row.task_id, 'system', 'DuckDock', m().acceptDropped(e.message));
  }
  announce({ type: 'state' });
}

export async function acceptDue(now = Date.now()): Promise<void> {
  for (const row of dueAccepts(now)) {
    const taken = takeAccept(row.task_id);
    if (taken) await carryOutHeld(taken);
  }
  wakeAccepts();
}

function holdAcceptance(input: ApproveInput, actor: Actor): { ok: true } {
  if (actor.kind !== 'operator' && actor.kind !== 'external') throw new CommandError('forbidden', m().decisionIsPersons);
  checkedAccept(input, actor);
  if (!holdAccept({ task_id: input.id, input: JSON.stringify(input), actor: JSON.stringify(actor), due: Date.now() + ACCEPT_UNDO_MS })) throw new CommandError('conflict', m().acceptPending);
  announce({ type: 'state' });
  wakeAccepts();
  return { ok: true };
}

export const taskApprove = define({
  name: 'task.approve',
  rules: 'decides',
  lead: 'ask',
  effect: 'write',
  description: 'Accept a task that waits for a decision. What happens next is what its pipeline has after the person: a merge, a pull request, or nothing, and then the branch is kept.',
  input: approveInput.extend({ undoable: z.boolean().optional().describe('Record the acceptance now and carry it out when the undo window ends, so the person can take it back with task.accept_undo meanwhile. Only a person accepts this way.') }),
  run: async ({ undoable, ...input }, actor): Promise<{ ok: true }> => (undoable ? holdAcceptance(input, actor) : carryOutAccept(input, actor)),
});

function heldOf(id: string, actor: Actor): PendingAccept {
  decided(id, actor);
  const taken = takeAccept(id);
  if (!taken) throw new CommandError('conflict', m().acceptNotPending);
  wakeAccepts();
  return taken;
}

export const taskAcceptUndo = define({
  name: 'task.accept_undo',
  effect: 'write',
  description: 'Take back an acceptance made with an undo window before it is carried out: the task keeps waiting for the decision and nothing is logged.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor): { ok: true } => {
    heldOf(id, actor);
    addEvent(id, 'review', signed(actor), m().acceptTakenBack(signed(actor)));
    announce({ type: 'state' });
    return { ok: true };
  },
});

export const taskAcceptNow = define({
  name: 'task.accept_now',
  effect: 'write',
  description: 'Carry out an acceptance made with an undo window at once, without waiting for the window to end.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor): Promise<{ ok: true }> => {
    await carryOutHeld(heldOf(id, actor));
    return { ok: true };
  },
});

export const taskMerged = define({
  name: 'task.merged',
  effect: 'read',
  description: 'Whether the changes of a task were merged into the base branch and whether that merge was undone since.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor): Promise<Merged> => { const { task, project } = decided(id, actor); return mergedState(project, task); },
});

export const taskUndo = define({
  name: 'task.undo',
  lead: 'ask',
  effect: 'destructive',
  description: 'Undo the changes an accepted task merged into the base branch: one new commit that takes them back out, the history stays. Later changes of other tasks are kept; when they touch the same lines the undo is refused and nothing changes.',
  input: z.object({ id: z.string() }),
  run: async ({ id }, actor): Promise<{ ok: true }> => {
    const { task, project } = decided(id, actor);
    const state = await mergedState(project, task);
    if (!state.merged) throw new CommandError('invalid', m().undoNothing);
    if (state.undone) throw new CommandError('conflict', m().undoAlready);
    try { await undoMerge(project, task); } catch (e) { throw new CommandError('conflict', e instanceof Error ? e.message : String(e)); }
    addEvent(task.id, 'system', signed(actor), m().undone(project.base_branch));
    logDecision({ task, kind: 'undone', actor });
    announce({ type: 'state' });
    return { ok: true };
  },
});

export const taskReject = define({
  name: 'task.reject',
  rules: 'decides',
  lead: 'ask',
  effect: 'write',
  description: 'Return a task that waits for a decision to its author, with a comment saying what to change.',
  input: z.object({ id: z.string(), comment: z.string().trim() }),
  run: (input, actor): { ok: true } => {
    if (!input.comment) throw new CommandError('invalid', m().reworkCommentRequired);
    const { task } = waiting(input.id, actor);
    logDecision({ task, kind: 'returned', actor, why: input.comment });
    releaseHolds(task.id);
    addEvent(task.id, 'review', signed(actor), m().returnedForRework(input.comment), { detail: JSON.stringify({ correction: input.comment, verdict: CHANGES }) });
    stepEnds(task.id, { status: 'done', outcome: 'changes', note: input.comment });
    const line = m().decidedReturned(input.comment, reworker(task));
    noteReport(task.id, { decided: { ts: Date.now(), kind: 'returned', text: line } });
    movedBy(task.id, moveOf(actor, m().whyReturned), () => setTask(task.id, { status: 'ready', pending_input: inputAdded(task.id, m().operatorRework(input.comment)) }));
    echoDecision(getTask(task.id) ?? task, line, false);
    queueChanged();
    return { ok: true };
  },
});

export const decisionLog = define({
  name: 'decision.log',
  effect: 'read',
  description: 'The log of decisions on tasks: who accepted, returned, undid or accepted despite the criteria, why, and the evidence at that moment. Give task_id for one task, or project_id and days for a project.',
  input: z.object({ task_id: z.string().optional(), project_id: z.string().optional(), days: z.number().int().min(1).max(LOG_DAYS_MAX).default(LOG_DAYS) }),
  run: ({ task_id, project_id, days }) => {
    if (task_id) return decisionsOfTask(task_id);
    if (!project_id) throw new CommandError('invalid', m().decisionLogNeeds);
    return decisionsSince(project_id, Date.now() - days * DAY_MS);
  },
});

const holderOf = (actor: Actor): { by: string; rule_id: string | null; event: string } => (actor.kind === 'rule'
  ? { by: m().ruleDecider(actor.name, actor.by), rule_id: actor.ruleId, event: JSON.stringify(actor.event) }
  : { by: signed(actor), rule_id: null, event: '{}' });

export const decisionHold = define({
  name: 'decision.hold',
  rules: 'free',
  lead: 'draft',
  effect: 'write',
  description: 'Hold the decision on a task that waits at a person step: it cannot be accepted until the hold goes, except by a person giving a reason. A hold put by a rule stands while that rule is on and its conditions still pass; a hold put by a person stands until decision.release or the decision.',
  input: z.object({ task_id: z.string(), why: z.string().trim().max(WHY_CHARS).optional() }),
  run: ({ task_id, why }, actor) => {
    if (actor.kind === 'agent') throw new CommandError('forbidden', m().decisionIsPersons);
    const task = getTask(task_id);
    const stage = task && personStage(task);
    if (!task || !stage) throw new CommandError('conflict', m().notAtPersonStep);
    const hold = putHold({ task_id: task.id, stage_id: stage.id, why: why ?? '', ...holderOf(actor) });
    addEvent(task.id, 'system', hold.by, m().decisionHeld(hold.by, hold.why));
    return hold;
  },
});

export const decisionRelease = define({
  name: 'decision.release',
  rules: 'free',
  lead: 'draft',
  effect: 'write',
  description: 'Take every hold off the decision on a task, so a person can accept it as the criteria allow.',
  input: z.object({ task_id: z.string() }),
  run: ({ task_id }, actor) => {
    if (actor.kind === 'agent') throw new CommandError('forbidden', m().decisionIsPersons);
    const task = getTask(task_id);
    if (!task) throw new CommandError('not_found', m().taskNotFound);
    const released = releaseHolds(task.id);
    if (released) addEvent(task.id, 'system', holderOf(actor).by, m().decisionReleased);
    return { released };
  },
});
