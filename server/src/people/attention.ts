import { z } from 'zod';
import { announce, onAnnounced } from '../platform/bus.js';
import { when } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { addChat, addNotice, closeNotices, closeSubject, decisionsOfTask, deleteNoticesOf, getConversation, getNotice, openTaskThread, taskThreadOf, getProject, getTask, listEvents, listNotices, listTasks, openNoticesOf, setTask, projectSpentSince, raisedSince, readNotices, taskReport, type DecisionKind, type Notice, type Project, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { midnight, weekAgo } from '../platform/days.js';
import { authorOnly, waitingOf } from './waiting.js';
import { signedBy } from './people.ee.js';
import { notifySettingsOf, recipientsOf } from './notifySettings.js';
import { wants, type NotifyKind } from './notify.shared.js';
import { STATUS_EVENT, readMove } from '../shapes/taskMoves.shared.js';

type TaskKind = Extract<NotifyKind, 'decision' | 'question' | 'stopped' | 'merged'>;
export interface LeadRule { id: TaskKind; lead: boolean }
export const LEAD_RULES: LeadRule[] = [
  { id: 'decision', lead: true },
  { id: 'question', lead: true },
  { id: 'stopped', lead: true },
  { id: 'merged', lead: false },
];
export const PROJECT_CHANNELS = ['lead'] as const;
export type Rules = Record<string, { lead: boolean }>;

const LISTED = 100;
const TEXT_LIMIT = 400;
const WAITING_BATCH_MS = 15_000;
const BUDGET_NEAR_SHARE = 0.8;
const PERCENT = 100;

const toWhom = (task: Task): string[] => waitingOf(task)?.people ?? authorOnly(task);
const noticed = (notice: Notice | undefined) => { if (notice) announce({ type: 'notice', notice }); };

const chosen = z.boolean().optional().catch(undefined);
const ownRules = z.record(z.string(), z.object({ lead: chosen }).catch({ lead: undefined }));

export function rulesOf(project: Pick<Project, 'notify'>): Rules {
  const own = readJson(project.notify, ownRules, {});
  return Object.fromEntries(LEAD_RULES.map((rule) => [rule.id, { lead: own[rule.id]?.lead ?? rule.lead }]));
}
export const parseRules = (raw: unknown): Rules => rulesOf({ notify: JSON.stringify(raw && typeof raw === 'object' ? raw : {}) });

const seenBy = (notice: Notice, person: string) => recipientsOf(notice.people).includes(person) && wants(notifySettingsOf(person), notice.kind, 'inbox');
export const notices = (person: string): Notice[] => listNotices(LISTED).filter((n) => seenBy(n, person));
export function markRead(ids: number[] | null, projectId: string | null) { readNotices(ids, projectId); announce({ type: 'notices' }); }

function reason(task: Task): string {
  const said = listEvents(task.id).findLast((e) => e.kind === 'system' || e.kind === 'review');
  const work = taskReport(task).work;
  const unmet = work?.criteria.filter((c) => !c.met).length ?? 0;
  const account = work ? m().reportBrief(work.summary, unmet, work.unfinished) : '';
  return [said?.text ?? '', account].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, TEXT_LIMIT);
}

export interface WaitingTask { id: string; title: string; kind: string }
const batches = new Map<string, { timer: NodeJS.Timeout | null; pending: Notice[] }>();
let waitingShown: (projectId: string, tasks: WaitingTask[], people: string[]) => void = () => {};
export function onWaiting(fn: typeof waitingShown) { waitingShown = fn; }

let handed: (task: Task) => string = () => '';
export function onHanded(fn: typeof handed) { handed = fn; }

let nudge: (conversationId: string, text: string) => void = () => {};
export function onNudge(fn: typeof nudge) { nudge = fn; }

const MAX_DECIDED = 20;
const decided = new Map<string, string[]>();
export function noteDecided(conversationId: string, line: string) { decided.set(conversationId, [...(decided.get(conversationId) ?? []), line].slice(-MAX_DECIDED)); }
export function takeDecided(conversationId: string): string[] {
  const lines = decided.get(conversationId) ?? [];
  decided.delete(conversationId);
  return lines;
}

const originOf = (task: Task) => (task.conversation_id ? getConversation(task.conversation_id) : undefined);
const threadOwner = (task: Task) => originOf(task)?.person_id ?? (task.author || signedBy());
export function noteTaskDecided(task: Task, line: string, threadId = taskThreadOf(task.id, threadOwner(task))?.id) {
  for (const id of new Set([originOf(task)?.id, threadId])) if (id) noteDecided(id, line);
}

export function echoDecision(task: Task, line: string, goesOn: boolean) {
  const own = originOf(task);
  const thread = openTaskThread(task, threadOwner(task));
  noteTaskDecided(task, line, thread.id);
  addChat(task.project_id, 'system', line, { conversationId: thread.id });
  if (!own || !goesOn || !task.follow_up) return;
  setTask(task.id, { follow_up: '' }, false);
  nudge(own.id, m().leadFollowUp(line, task.follow_up, handed(task), !!task.parent_id));
}

const waitingTask = (n: Notice): WaitingTask => ({ id: n.task_id ?? '', title: n.title, kind: m().noticeKinds[n.kind] ?? n.kind });
function showWaiting(notice: Notice) {
  const batch = batches.get(notice.project_id) ?? { timer: null, pending: [] };
  batches.set(notice.project_id, batch);
  batch.pending.push(notice);
  batch.timer ??= setTimeout(() => {
    batch.timer = null;
    const still = batch.pending.filter((n) => !getNotice(n.id)?.closed);
    batch.pending = [];
    const everyone = still.some((n) => !n.people.length);
    if (still.length) waitingShown(notice.project_id, still.map(waitingTask), everyone ? [] : [...new Set(still.flatMap((n) => n.people))]);
  }, WAITING_BATCH_MS);
}

export function leadMailbox(projectId: string): Notice[] {
  const project = getProject(projectId);
  if (!project) return [];
  const rules = rulesOf(project);
  return openNoticesOf(projectId).filter((n) => rules[n.kind]?.lead === true);
}

const movedByPerson = (task: Task): boolean => readMove(listEvents(task.id).findLast((e) => e.kind === STATUS_EVENT)?.detail)?.person === true;
const PERSON_ACCEPTS: readonly DecisionKind[] = ['accepted', 'overridden'];
const acceptedByPerson = (task: Task): boolean => { const last = decisionsOfTask(task.id)[0]; return last?.decider_kind === 'person' && PERSON_ACCEPTS.includes(last.kind); };
const personsOwn = (task: Task, kind: TaskKind): boolean => movedByPerson(task) || (kind === 'merged' && acceptedByPerson(task));

function kindOf(task: Task): TaskKind | null {
  if (task.status === 'review') return waitingOf(task)?.kind === 'question' ? 'question' : 'decision';
  if (task.status === 'blocked') return 'stopped';
  return task.status === 'done' ? 'merged' : null;
}

const states = new Map<string, string>();
function onTask(task: Task) {
  const kind = kindOf(task);
  const at = `${task.status}:${kind ?? ''}`;
  const before = states.get(task.id);
  states.set(task.id, at);
  if (before === at) return;
  for (const closed of closeNotices(task.id, kind)) noticed(closed);
  const project = getProject(task.project_id);
  if (!kind || !project || before === undefined || personsOwn(task, kind)) return;
  const notice = addNotice({ project_id: project.id, task_id: task.id, subject: '', kind, title: task.title, text: reason(task), people: toWhom(task) });
  noticed(notice);
  if (rulesOf(project)[kind]?.lead) showWaiting(notice);
}

export interface Raised { project_id: string; subject: string; kind: Exclude<NotifyKind, TaskKind>; title: string; text: string; people: string[] }
export function raise(given: Raised): Notice {
  const notice = addNotice({ ...given, task_id: null, text: given.text.slice(0, TEXT_LIMIT) });
  noticed(notice);
  return notice;
}
export const settle = (subject: string) => { for (const closed of closeSubject(subject)) noticed(closed); };

interface BudgetWindow { subject: string; since: () => number; limit: (p: Project) => number; title: (project: string, percent: number) => string; text: (spent: number, limit: number) => string }
const BUDGET_WINDOWS: BudgetWindow[] = [
  { subject: 'budget', since: midnight, limit: (p) => p.daily_budget_tokens, title: (project, percent) => m().budgetNoticeTitle(project, percent), text: (spent, limit) => m().budgetNoticeText(spent, limit) },
  { subject: 'budget-week', since: weekAgo, limit: (p) => p.weekly_budget_tokens, title: (project, percent) => m().weekBudgetNoticeTitle(project, percent), text: (spent, limit) => m().weekBudgetNoticeText(spent, limit) },
];
function watchWindow(project: Project, window: BudgetWindow) {
  const limit = window.limit(project);
  if (limit <= 0) return;
  const spent = projectSpentSince(project.id, window.since());
  const share = spent / limit;
  const level = share >= 1 ? 'spent' : share >= BUDGET_NEAR_SHARE ? 'near' : null;
  if (!level) return;
  const subject = `${window.subject}:${level}`;
  if (raisedSince(project.id, 'budget', window.since()).some((n) => n.subject === subject)) return;
  raise({ project_id: project.id, subject, kind: 'budget', title: window.title(project.name, Math.round(share * PERCENT)), text: window.text(spent, limit), people: [] });
}
function watchBudget(projectId: string | undefined) {
  const project = projectId ? getProject(projectId) : undefined;
  if (project) for (const window of BUDGET_WINDOWS) watchWindow(project, window);
}

export function watchAttention() {
  for (const t of listTasks()) states.set(t.id, `${t.status}:${kindOf(t) ?? ''}`);
  onAnnounced({
    task: ({ task }) => onTask(getTask(task.id) ?? task),
    task_deleted: ({ id }) => { states.delete(id); deleteNoticesOf(id); announce({ type: 'notices' }); },
  });
  when('agentRunOver', ({ taskId }) => watchBudget(getTask(taskId)?.project_id));
  when('leadAnswered', ({ conversationId }) => watchBudget(getConversation(conversationId)?.project_id));
}
