import { z } from 'zod';
import type { BatteryTask } from './battery/types.js';
import { chat, command, Refused, state, type Instance, type TaskView } from './duckdock.js';
import type { Outcome } from './record.js';

const POLL_MS = 3_000;
const MAX_APPROVALS = 4;
const MAX_ROUNDTRIPS = 2;
const IDLE_POLLS_BEFORE_NUDGE = 2;
const ASKS_IN_LAST_CHARS = 300;
const NUDGE = 'Yes, go ahead and start it.';
const LET_AGENT_DECIDE = 'There is nobody to ask: decide yourself, say what you assumed, and go on.';
const SETTLED = ['done', 'blocked'];

export interface Driven { outcome: Outcome; approvals: number; roundtrips: number; manualStarts: number; sentAt: number }

interface Progress { approvals: number; roundtrips: number; manualStarts: number; idlePolls: number; answered: Set<string> }

export async function start(instance: Instance, projectId: string, task: BatteryTask): Promise<number> {
  const sentAt = Date.now();
  if (task.entry.kind === 'task') await command(instance, 'task.create', { project_id: projectId, title: task.entry.title, description: task.entry.description, start: true, ...(task.entry.pipeline ? { pipeline: task.entry.pipeline } : {}) }, z.unknown());
  else await command(instance, 'chat.send', { project_id: projectId, text: task.entry.text }, z.unknown());
  return sentAt;
}

async function stopAll(instance: Instance, tasks: TaskView[]) {
  for (const one of tasks.filter((t) => !SETTLED.includes(t.status))) await command(instance, 'task.stop', { id: one.id }, z.unknown()).catch(() => undefined);
}

async function tendTask(instance: Instance, one: TaskView, progress: Progress): Promise<Outcome | null> {
  if (one.status === 'backlog') {
    await command(instance, 'task.update', { id: one.id, status: 'ready' }, z.unknown());
    progress.manualStarts += 1;
    return null;
  }
  if (one.status !== 'review') return null;
  const waitingAt = `${one.id}:${one.stage_id ?? ''}:${progress.approvals}:${progress.roundtrips}`;
  if (progress.answered.has(waitingAt)) return null;
  progress.answered.add(waitingAt);
  if (progress.approvals >= MAX_APPROVALS) return 'review_loop';
  try {
    await command(instance, 'task.approve', { id: one.id }, z.unknown());
    progress.approvals += 1;
  } catch (refusal) {
    if (!(refusal instanceof Refused)) throw refusal;
    await command(instance, 'task.message', { id: one.id, text: LET_AGENT_DECIDE }, z.unknown());
    progress.roundtrips += 1;
  }
  return null;
}

async function tendChat(instance: Instance, projectId: string, tasks: TaskView[], progress: Progress): Promise<'busy' | 'idle' | Outcome> {
  const talk = await chat(instance, projectId);
  if (talk.question !== null && talk.question !== undefined) {
    await command(instance, 'chat.dismiss_question', { project_id: projectId }, z.unknown());
    progress.roundtrips += 1;
    return 'busy';
  }
  if (talk.busy) { progress.idlePolls = 0; return 'busy'; }
  if (tasks.length) return 'idle';
  progress.idlePolls += 1;
  if (progress.idlePolls < IDLE_POLLS_BEFORE_NUDGE) return 'busy';
  const last = talk.messages.filter((m) => m.role === 'agent').pop()?.text ?? '';
  if (progress.roundtrips >= MAX_ROUNDTRIPS || !last.slice(-ASKS_IN_LAST_CHARS).includes('?')) return 'no_task';
  await command(instance, 'chat.send', { project_id: projectId, text: NUDGE }, z.unknown());
  progress.roundtrips += 1;
  progress.idlePolls = 0;
  return 'busy';
}

export async function drive(instance: Instance, projectId: string, task: BatteryTask, sentAt: number): Promise<Driven> {
  const progress: Progress = { approvals: 0, roundtrips: 0, manualStarts: 0, idlePolls: 0, answered: new Set() };
  const deadline = sentAt + task.timeoutMs;
  const done = (outcome: Outcome): Driven => ({ outcome, approvals: progress.approvals, roundtrips: progress.roundtrips, manualStarts: progress.manualStarts, sentAt });
  while (Date.now() < deadline) {
    await Bun.sleep(POLL_MS);
    const tasks = (await state(instance)).tasks.filter((t) => t.project_id === projectId);
    const talk = task.entry.kind === 'chat' ? await tendChat(instance, projectId, tasks, progress) : 'idle';
    if (talk !== 'busy' && talk !== 'idle') return done(talk);
    if (task.routeOnly && tasks.length && talk === 'idle') { await stopAll(instance, tasks); return done('route_only'); }
    for (const one of tasks) {
      const ended = await tendTask(instance, one, progress);
      if (ended) { await stopAll(instance, tasks); return done(ended); }
    }
    if (talk === 'idle' && tasks.length && tasks.every((t) => SETTLED.includes(t.status))) return done(tasks.every((t) => t.status === 'done') ? 'done' : 'blocked');
  }
  await stopAll(instance, (await state(instance)).tasks.filter((t) => t.project_id === projectId));
  return done('timeout');
}
