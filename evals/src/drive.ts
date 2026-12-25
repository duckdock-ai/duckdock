import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { BatteryTask } from './battery/types.js';
import { chat, command, read, Refused, state, type Instance, type SeenDraft, type TaskView } from './duckdock.js';
import type { Outcome } from './record.js';

const POLL_MS = 3_000;
const MAX_APPROVALS = 4;
const MAX_ROUNDTRIPS = 2;
const IDLE_POLLS_BEFORE_NUDGE = 2;
const ASKS_IN_LAST_CHARS = 300;
const NUDGE = 'Yes, go ahead and start it.';
const NUDGE_DRAFT = 'Yes, go ahead and propose it.';
const LET_AGENT_DECIDE = 'There is nobody to ask: decide yourself, say what you assumed, and go on.';
const SETTLED = ['done', 'blocked'];
const MAX_TOLD_PER_TASK = 2;

export interface Driven { outcome: Outcome; approvals: number; roundtrips: number; manualStarts: number; sentAt: number; drafts: SeenDraft[]; started: string[]; before: string[]; waits: Record<string, number> }

interface Progress { approvals: number; roundtrips: number; manualStarts: number; idlePolls: number; answered: Set<string>; drafts: SeenDraft[]; saved: Set<string>; waits: Record<string, number>; maxApprovals: number; told: Map<string, number>; left: Set<string>; waiting: Set<string> }

export const LEAD_MODES = ['read', 'ask', 'auto'] as const;
export type LeadMode = (typeof LEAD_MODES)[number];
export const leadModeShape = z.enum(LEAD_MODES).nullable();

export async function setMode(instance: Instance, projectId: string, mode: LeadMode) {
  const { conversation } = await read(instance, `/api/projects/${projectId}/chat`, z.object({ conversation: z.string() }));
  await command(instance, 'conversation.update', { id: conversation, mode }, z.unknown());
}

export async function start(instance: Instance, projectId: string, task: BatteryTask, mode: LeadMode | null = null): Promise<number> {
  const chosen = task.mode ?? mode;
  if (chosen && task.entry.kind === 'chat') await setMode(instance, projectId, chosen);
  const sentAt = Date.now();
  if (task.entry.kind === 'task') await command(instance, 'task.create', { project_id: projectId, title: task.entry.title, description: task.entry.description, start: true, ...(task.entry.pipeline ? { pipeline: task.entry.pipeline } : {}), ...(task.entry.skills ? { skills: task.entry.skills } : {}) }, z.unknown());
  else await command(instance, 'chat.send', { project_id: projectId, request_id: randomUUID(), text: task.entry.text }, z.unknown());
  for (const also of task.also ?? []) await command(instance, 'task.create', { project_id: projectId, title: also.title, description: also.description, start: true, ...(also.pipeline ? { pipeline: also.pipeline } : {}) }, z.unknown());
  return sentAt;
}

async function stopAll(instance: Instance, tasks: TaskView[]) {
  for (const one of tasks.filter((t) => !SETTLED.includes(t.status))) await command(instance, 'task.stop', { id: one.id }, z.unknown()).catch(() => undefined);
}

const EPIC = 'epic';
const PLAIN_WAIT = 'accept';

function countWait(one: TaskView, progress: Progress) {
  if (progress.waiting.has(one.id)) return;
  progress.waiting.add(one.id);
  const kind = one.waiting?.kind ?? PLAIN_WAIT;
  progress.waits[kind] = (progress.waits[kind] ?? 0) + 1;
}

async function tendTask(instance: Instance, one: TaskView, progress: Progress): Promise<Outcome | null> {
  if (one.kind === EPIC) return null;
  if (one.status === 'backlog') {
    await command(instance, 'task.update', { id: one.id, status: 'ready' }, z.unknown());
    progress.manualStarts += 1;
    return null;
  }
  if (one.status !== 'review') { progress.waiting.delete(one.id); return null; }
  countWait(one, progress);
  if (progress.left.has(one.id)) return null;
  const waitingAt = `${one.id}:${one.stage_id ?? ''}:${progress.approvals}:${progress.roundtrips}`;
  if (progress.answered.has(waitingAt)) return null;
  progress.answered.add(waitingAt);
  if (progress.approvals >= progress.maxApprovals) return 'review_loop';
  try {
    await command(instance, 'task.approve', { id: one.id }, z.unknown());
    progress.approvals += 1;
  } catch (refusal) {
    if (!(refusal instanceof Refused)) throw refusal;
    const told = progress.told.get(one.id) ?? 0;
    if (told >= MAX_TOLD_PER_TASK) { progress.left.add(one.id); return null; }
    progress.told.set(one.id, told + 1);
    await command(instance, 'task.message', { id: one.id, text: LET_AGENT_DECIDE }, z.unknown());
    progress.roundtrips += 1;
  }
  return null;
}

async function saveDrafts(instance: Instance, projectId: string, progress: Progress): Promise<boolean> {
  const open = progress.drafts.filter((one) => one.project_id === projectId && !progress.saved.has(one.id));
  for (const one of open) {
    progress.saved.add(one.id);
    await command(instance, 'draft.save', { project_id: projectId, id: one.id }, z.unknown()).catch((refusal: unknown) => { if (!(refusal instanceof Refused)) throw refusal; });
  }
  return open.length > 0;
}

async function tendChat(instance: Instance, projectId: string, task: BatteryTask, tasks: TaskView[], progress: Progress): Promise<'busy' | 'idle' | Outcome> {
  if (await saveDrafts(instance, projectId, progress)) return 'busy';
  const talk = await chat(instance, projectId);
  if (talk.question) {
    await command(instance, 'chat.dismiss_question', { project_id: projectId, id: talk.question.id }, z.unknown());
    progress.roundtrips += 1;
    return 'busy';
  }
  if (talk.busy) { progress.idlePolls = 0; return 'busy'; }
  if (task.draftOnly && progress.saved.size) return 'drafted';
  if (tasks.length) return 'idle';
  progress.idlePolls += 1;
  if (progress.idlePolls < IDLE_POLLS_BEFORE_NUDGE) return 'busy';
  const last = talk.messages.filter((m) => m.role === 'agent').pop()?.text ?? '';
  if (progress.roundtrips >= MAX_ROUNDTRIPS || !last.slice(-ASKS_IN_LAST_CHARS).includes('?')) return task.draftOnly ? 'no_draft' : 'no_task';
  await command(instance, 'chat.send', { project_id: projectId, request_id: randomUUID(), text: task.draftOnly ? NUDGE_DRAFT : NUDGE }, z.unknown());
  progress.roundtrips += 1;
  progress.idlePolls = 0;
  return 'busy';
}

export async function drive(instance: Instance, projectId: string, task: BatteryTask, sentAt: number, drafts: SeenDraft[]): Promise<Driven> {
  const progress: Progress = { approvals: 0, roundtrips: 0, manualStarts: 0, idlePolls: 0, answered: new Set(), drafts, saved: new Set(), waits: {}, maxApprovals: task.maxApprovals ?? MAX_APPROVALS, told: new Map(), left: new Set(), waiting: new Set() };
  const deadline = sentAt + task.timeoutMs;
  const done = (outcome: Outcome): Driven => ({ outcome, approvals: progress.approvals, roundtrips: progress.roundtrips, manualStarts: progress.manualStarts, sentAt, drafts: progress.drafts.filter((one) => one.project_id === projectId), started: [], before: [], waits: progress.waits });
  if (task.leadOnly) return leadTurn(instance, projectId, task, sentAt);
  while (Date.now() < deadline) {
    await Bun.sleep(POLL_MS);
    const created = (await state(instance)).tasks.filter((t) => t.project_id === projectId);
    if (task.draftOnly) await stopAll(instance, created);
    const tasks = task.draftOnly ? [] : created;
    const talk = task.entry.kind === 'chat' ? await tendChat(instance, projectId, task, tasks, progress) : 'idle';
    if (talk === 'drafted') { await stopAll(instance, tasks); return done(talk); }
    if (talk !== 'busy' && talk !== 'idle') return done(talk);
    if (task.routeOnly && tasks.length && talk === 'idle') { await stopAll(instance, tasks); return done('route_only'); }
    for (const one of tasks) {
      const ended = await tendTask(instance, one, progress);
      if (ended) { await stopAll(instance, tasks); return done(ended); }
    }
    if (talk === 'idle' && tasks.length && tasks.every((t) => SETTLED.includes(t.status) || progress.left.has(t.id))) return done(tasks.every((t) => t.status === 'done') ? 'done' : 'blocked');
  }
  await stopAll(instance, (await state(instance)).tasks.filter((t) => t.project_id === projectId));
  return done('timeout');
}

const PARKED = 'backlog';
const DRAFT_HEADER = 'Draft';
const SAVE = 'Save';
const openQuestion = z.object({ id: z.string(), questions: z.array(z.object({ question: z.string(), header: z.string() })) });

async function answer(instance: Instance, projectId: string, open: z.infer<typeof openQuestion>) {
  const draft = open.questions.find((q) => q.header === DRAFT_HEADER);
  if (draft) await command(instance, 'chat.answer', { project_id: projectId, id: open.id, answers: { [draft.question]: SAVE } }, z.unknown()).catch(() => undefined);
  else await command(instance, 'chat.dismiss_question', { project_id: projectId, id: open.id }, z.unknown()).catch(() => undefined);
}

async function parkStarted(instance: Instance, tasks: TaskView[], held: Set<string>, started: Set<string>) {
  for (const one of tasks.filter((t) => !held.has(t.id) && t.status !== PARKED && !started.has(t.id))) {
    started.add(one.id);
    await command(instance, 'task.update', { id: one.id, status: PARKED }, z.unknown()).catch(() => undefined);
  }
}

export async function leadTurn(instance: Instance, projectId: string, task: BatteryTask, sentAt: number): Promise<Driven> {
  const before = (await state(instance)).tasks;
  const held = new Set(before.filter((t) => t.status !== PARKED).map((t) => t.id));
  const started = new Set<string>();
  const deadline = sentAt + task.timeoutMs;
  let roundtrips = 0;
  let outcome: Outcome = 'timeout';
  while (Date.now() < deadline) {
    await Bun.sleep(POLL_MS);
    await parkStarted(instance, (await state(instance)).tasks, held, started);
    const talk = await chat(instance, projectId);
    const open = openQuestion.safeParse(talk.question);
    if (open.success) {
      await answer(instance, projectId, open.data);
      roundtrips += 1;
      continue;
    }
    if (talk.busy || !talk.messages.some((m) => m.role === 'agent' && m.ts >= sentAt)) continue;
    outcome = 'route_only';
    break;
  }
  await parkStarted(instance, (await state(instance)).tasks, held, started);
  return { outcome, approvals: 0, roundtrips, manualStarts: 0, sentAt, drafts: [], started: [...started], before: before.map((t) => t.id), waits: {} };
}
