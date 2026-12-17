import { z } from 'zod';
import {
  activeGoals, addChat, addGoal, epicTasks, getAsk, getConversation, getGoal, getTask, goalsOfProject, noteGoal, projectTasks, queuedInputs, seesConversation,
  type GoalStatus, type LeadGoal, type Task,
} from '../db.js';
import { onAnnounced } from '../platform/bus.js';
import { CommandError, define, mayManage, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { when, whenTaskEvent, type TaskEventFields } from '../platform/lifecycle.js';
import { HOUR_MS, MINUTE_MS } from '../platform/units.js';
import { signedBy } from '../people/people.ee.js';
import { waitingOf } from '../people/waiting.js';
import { finishedWithin } from '../notify/facts.js';
import { dollarsText } from '../shapes/budget.shared.js';
import type { TaskEventName } from '../shapes/taskEvents.shared.js';
import { chatBusy, personConversation, wakeLead } from './chat.js';
import { goalLeft, goalSpent } from './goalLine.js';

export const GOAL_TICK_MINUTES = 15;
const GOAL_TICK_MS = GOAL_TICK_MINUTES * MINUTE_MS;
const GOAL_HOURS_MAX = 72;
const GOAL_TEXT_CHARS = 600;
const GOALS_LISTED = 10;
const REASONS_KEPT = 8;
const HOURS_IN_DAY = 24;
const MINUTES_IN_HOUR = 60;
const CLOCK = /^(\d{1,2}):(\d{2})$/;
const ACTIVE: GoalStatus = 'active';

type Ended = Exclude<GoalStatus, 'active'>;

const scopeOf = (goal: Pick<LeadGoal, 'project_id' | 'epic_id'>): Task[] =>
  (goal.epic_id ? epicTasks(goal.epic_id) : projectTasks(goal.project_id).filter((task) => task.kind !== 'epic' && !task.archived));
const covers = (goal: Pick<LeadGoal, 'project_id' | 'epic_id'>, task: Task): boolean => (goal.epic_id ? task.parent_id === goal.epic_id : task.project_id === goal.project_id);

function clockToday(hours: number, minutes: number, now: number): number {
  const at = new Date(now);
  at.setHours(hours, minutes, 0, 0);
  if (at.getTime() <= now) at.setDate(at.getDate() + 1);
  return at.getTime();
}

export function deadlineOf(given: { until?: string | undefined; hours?: number | undefined }, now: number): number | null {
  if (given.hours) return now + given.hours * HOUR_MS;
  const said = given.until?.trim();
  if (!said) return null;
  const clock = CLOCK.exec(said);
  if (clock) {
    const [hours, minutes] = [Number(clock[1]), Number(clock[2])];
    if (hours >= HOURS_IN_DAY || minutes >= MINUTES_IN_HOUR) throw new CommandError('invalid', m().goal.badTime(said));
    return clockToday(hours, minutes, now);
  }
  const parsed = Date.parse(said);
  if (Number.isNaN(parsed)) throw new CommandError('invalid', m().goal.badTime(said));
  if (parsed <= now) throw new CommandError('invalid', m().goal.pastTime);
  return parsed;
}

function conversationFor(actor: Actor, projectId: string, given: string | undefined): string {
  if (actor.kind === 'lead') {
    if (actor.projectId !== projectId || !actor.conversationId) throw new CommandError('invalid', m().goal.noConversation);
    return actor.conversationId;
  }
  if (actor.kind !== 'operator' && actor.kind !== 'external') throw new CommandError('forbidden', m().goal.noConversation);
  const person = personOf(actor);
  const named = given ? getConversation(given) : undefined;
  if (named && named.project_id === projectId && seesConversation(named, signedBy(person))) return named.id;
  return personConversation(projectId, person).id;
}

function reportOf(goal: LeadGoal, why: string): string {
  const scope = scopeOf(goal);
  const ids = new Set(scope.map((task) => task.id));
  const now = Date.now();
  const done = finishedWithin({ since: goal.started, until: now + 1 }, goal.epic_id ? undefined : goal.project_id).filter((one) => ids.has(one.id)).map((one) => one.title);
  const left = scope.filter((task) => task.status !== 'done').map((task) => m().goal.leftTask(task.title, m().statusNames[task.status]));
  const decisions = scope.flatMap((task) => { const waits = waitingOf(task); return waits ? [m().goal.decision(task.title, m().waitKinds[waits.kind])] : []; });
  const minutes = Math.round((now - goal.started) / MINUTE_MS);
  const used = dollarsText(goalSpent(goal));
  const spent = goal.budget > 0 ? m().goal.spentOf(used, dollarsText(goal.budget)) : used;
  return m().goal.report({ text: goal.text, why, done, left, decisions, spent, time: m().goal.took(Math.floor(minutes / MINUTES_IN_HOUR), minutes % MINUTES_IN_HOUR) });
}

const pending = new Map<string, string[]>();

export function endGoal(goal: LeadGoal, status: Ended, why: string): void {
  if (getGoal(goal.id)?.status !== ACTIVE) return;
  noteGoal(goal.id, { status, ended: Date.now(), ended_by: why });
  pending.delete(goal.id);
  addChat(goal.project_id, 'agent', reportOf(goal, why), { conversationId: goal.conversation_id });
  scheduleGoals();
}

function overLimit(goal: LeadGoal): boolean {
  if (goal.until !== null && Date.now() >= goal.until) { endGoal(goal, 'late', m().goal.ended.late(m().goal.at(goal.until))); return true; }
  const spent = goalSpent(goal);
  if (goal.budget > 0 && spent >= goal.budget) { endGoal(goal, 'spent', m().goal.ended.spent(m().goal.spentOf(dollarsText(spent), dollarsText(goal.budget)))); return true; }
  const scope = goal.epic_id ? scopeOf(goal) : [];
  if (scope.length && scope.every((task) => task.status === 'done')) { endGoal(goal, 'reached', m().goal.ended.reached); return true; }
  return false;
}

function flush(goalId: string): void {
  const goal = getGoal(goalId);
  if (goal?.status !== ACTIVE) { pending.delete(goalId); return; }
  if (overLimit(goal)) return;
  const reasons = pending.get(goal.id);
  if (!reasons?.length || chatBusy(goal.conversation_id) || queuedInputs(goal.conversation_id).length) return;
  pending.delete(goal.id);
  noteGoal(goal.id, { woke: Date.now() }, false);
  wakeLead(goal.conversation_id, m().goal.wake(goal.text, goalLeft(goal, goalSpent(goal)), reasons.map((one) => `- ${one}`).join('\n')), goal.id);
}

export function wakeGoal(goal: Pick<LeadGoal, 'id'>, why: string): void {
  pending.set(goal.id, [...(pending.get(goal.id) ?? []), why].slice(-REASONS_KEPT));
  flush(goal.id);
}

let timer: ReturnType<typeof setTimeout> | undefined;
const dueOf = (goal: LeadGoal): number => { const tick = (goal.woke ?? goal.started) + GOAL_TICK_MS; return goal.until === null ? tick : Math.min(tick, goal.until); };
function tick(): void {
  const now = Date.now();
  for (const goal of activeGoals().filter((one) => dueOf(one) <= now)) {
    noteGoal(goal.id, { woke: now }, false);
    wakeGoal(goal, m().goal.why.tick);
  }
  scheduleGoals();
}
export function scheduleGoals(now = Date.now()): void {
  clearTimeout(timer);
  const goals = activeGoals();
  if (!goals.length) return;
  timer = setTimeout(tick, Math.max(0, Math.min(...goals.map(dueOf)) - now));
  timer.unref();
}

const goalInput = z.object({
  project_id: z.string(),
  text: z.string().trim().min(1).max(GOAL_TEXT_CHARS).describe('The goal in the person\'s words: what is done when it is reached'),
  until: z.string().optional().describe('When to stop: HH:MM today (tomorrow when it has passed) or an ISO date with a time'),
  hours: z.number().positive().max(GOAL_HOURS_MAX).optional().describe('Or how many hours from now to stop'),
  budget: z.number().positive().optional().describe('The most to spend in dollars, counted over every run of the project from now'),
  epic_id: z.string().optional().describe('The epic the goal covers: its tasks are the work, and the goal is reached when all are done. Without it the goal covers the project\'s backlog as you judge it.'),
  conversation_id: z.string().optional(),
});

const shownGoal = (goal: LeadGoal) => ({ ...goal, spent: goalSpent(goal), left: scopeOf(goal).filter((task) => task.status !== 'done').length });

export const goalSet = define({
  name: 'goal.set',
  effect: 'write',
  description: `Give the lead agent of this conversation a goal to work on by itself until a deadline (until or hours) and/or a budget in dollars, for example "finish the epic by 18:00, at most $20". The goal is the person's go: the lead starts the backlog tasks it covers without asking again, and DuckDock wakes it when a task is done, gets stuck, fails a check or a person answers, and every ${GOAL_TICK_MINUTES} minutes. At the deadline, at the budget, or when the epic is done it stops and posts one report in the conversation: what is done, what is left, what was spent and which decisions wait for the person. A new goal in the same conversation replaces the old one. It acts with the rights of the person who set it.`,
  input: goalInput,
  run: (input, actor): LeadGoal => {
    const now = Date.now();
    const until = deadlineOf(input, now);
    if (until === null && !input.budget) throw new CommandError('invalid', m().goal.needsLimit);
    const epic = input.epic_id ? getTask(input.epic_id) : undefined;
    if (input.epic_id && (epic?.project_id !== input.project_id || epic.kind !== 'epic')) throw new CommandError('not_found', m().goal.epicMissing);
    const conversation_id = conversationFor(actor, input.project_id, input.conversation_id);
    const before = activeGoals().find((one) => one.conversation_id === conversation_id);
    if (before) endGoal(before, 'stopped', m().goal.ended.replaced);
    const goal = addGoal({ project_id: input.project_id, conversation_id, person_id: signedBy(personOf(actor)), text: input.text, epic_id: input.epic_id ?? null, until, budget: input.budget ?? 0 });
    scheduleGoals();
    queueMicrotask(() => wakeGoal(goal, m().goal.why.started));
    return goal;
  },
  touches: (input) => [{ kind: 'view', id: 'state', act: 'opens' }, ...(input.epic_id ? [{ kind: 'task' as const, id: input.epic_id, act: 'changes' as const }] : [])],
});

export const goalStop = define({
  name: 'goal.stop',
  effect: 'write',
  description: 'End a goal of the lead agent now and post its report in the conversation. reached: true when the goal is done; otherwise it counts as stopped. The person who set it, someone who manages DuckDock, or the lead agent of that conversation may end it.',
  input: z.object({ id: z.string(), reached: z.boolean().default(false) }),
  run: ({ id, reached }, actor): LeadGoal => {
    const goal = getGoal(id);
    if (goal?.status !== ACTIVE) throw new CommandError('not_found', m().goal.missing);
    const ownLead = actor.kind === 'lead' && actor.conversationId === goal.conversation_id;
    const person = personOf(actor);
    if (!ownLead && !mayManage(actor) && signedBy(person) !== goal.person_id) throw new CommandError('forbidden', m().goal.notYours);
    endGoal(goal, reached ? 'reached' : 'stopped', reached ? m().goal.ended.reached : m().goal.ended.stopped(actor.kind === 'lead' ? m().chatAgentName : person?.name || m().moverPerson));
    return getGoal(id) ?? goal;
  },
  touches: () => [{ kind: 'view', id: 'state', act: 'opens' }],
});

export const goalList = define({
  name: 'goal.list',
  effect: 'read',
  description: 'The goals of the lead agent in a project, the active ones first: the goal, its deadline (until, ms), budget in dollars, spent so far in dollars, tasks left, status (active, reached, stopped, spent, late) and why it ended.',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => goalsOfProject(project_id, GOALS_LISTED).sort((a, b) => Number(b.status === ACTIVE) - Number(a.status === ACTIVE)).map(shownGoal),
});

export const goalsShown = (): ReturnType<typeof shownGoal>[] => activeGoals().map(shownGoal);

function whyOf(name: TaskEventName, task: Task, fields: TaskEventFields): string | null {
  const said = m().goal.why;
  switch (name) {
    case 'task.moved': return fields.to === 'done' ? said.done(task.title) : fields.to === 'blocked' ? said.stuck(task.title) : null;
    case 'task.waits': return said.waits(task.title);
    case 'task.failed': case 'run.failed': case 'hold.repeated': return said.stuck(task.title);
    case 'step.finished': return fields.outcome === 'failed' ? said.failed(task.title, String(fields.step ?? '')) : null;
    case 'pull_request.changed': return fields.checks === 'failing' ? said.checks(task.title) : null;
    case 'decision.made': return said.answered(task.title);
    default: return null;
  }
}

const wakeCovering = (task: Task, why: string) => { for (const goal of activeGoals()) if (covers(goal, task)) wakeGoal(goal, why); };

export function watchGoals(): void {
  whenTaskEvent((name, taskId, fields) => {
    const task = getTask(taskId);
    const why = task ? whyOf(name, task, fields) : null;
    if (task && why) wakeCovering(task, why);
  });
  when('askAnswered', ({ askId }) => {
    const task = getAsk(askId)?.task_id ? getTask(getAsk(askId)?.task_id ?? '') : undefined;
    if (task) wakeCovering(task, m().goal.why.allowed);
  });
  onAnnounced({ chat_busy: ({ conversation_id, busy }) => { if (!busy) for (const goal of activeGoals()) if (goal.conversation_id === conversation_id) flush(goal.id); } });
  scheduleGoals();
}
