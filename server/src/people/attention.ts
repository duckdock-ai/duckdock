import { z } from 'zod';
import { announce, onAnnounced } from '../platform/bus.js';
import { when } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { addNotice, closeNotices, closeSubject, deleteNoticesOf, getConversation, getNotice, getProject, getTask, listEvents, listNotices, listTasks, projectSpentSince, raisedSince, readNotices, taskReport, type Notice, type Project, type Task } from '../db.js';
import { m } from '../platform/i18n.js';
import { HOUR_MS } from '../platform/units.js';
import { wasOwn } from './ownAction.js';
import { authorOnly, waitingOf } from './waiting.js';
import { notifySettingsOf, recipientsOf } from './notifySettings.js';
import { wants, type NotifyKind } from './notify.shared.js';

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
const WAKE_DELAY_MS = 15_000;
const WAKES_PER_HOUR = 12;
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

const wakes = new Map<string, { timer: NodeJS.Timeout | null; pending: Notice[]; times: number[] }>();
let wake: (projectId: string, text: string) => void = () => {};
export function onWake(fn: typeof wake) { wake = fn; }

function queueWake(notice: Notice) {
  const state = wakes.get(notice.project_id) ?? { timer: null, pending: [], times: [] };
  wakes.set(notice.project_id, state);
  state.pending.push(notice);
  state.timer ??= setTimeout(() => {
    state.timer = null;
    const now = Date.now();
    state.times = state.times.filter((t) => now - t < HOUR_MS);
    const still = state.pending.filter((n) => !getNotice(n.id)?.closed);
    state.pending = [];
    if (!still.length || state.times.length >= WAKES_PER_HOUR) return;
    state.times.push(now);
    wake(notice.project_id, m().leadWake(still.map((n) => m().leadWakeLine(n.task_id ?? '', n.title, m().noticeKinds[n.kind] ?? n.kind, n.text)).join('\n')));
  }, WAKE_DELAY_MS);
}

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
  if (!kind || !project || before === undefined || wasOwn(task.id)) return;
  const notice = addNotice({ project_id: project.id, task_id: task.id, subject: '', kind, title: task.title, text: reason(task), people: toWhom(task) });
  noticed(notice);
  if (rulesOf(project)[kind]?.lead) queueWake(notice);
}

export interface Raised { project_id: string; subject: string; kind: Exclude<NotifyKind, TaskKind>; title: string; text: string; people: string[] }
export function raise(given: Raised): Notice {
  const notice = addNotice({ ...given, task_id: null, text: given.text.slice(0, TEXT_LIMIT) });
  noticed(notice);
  return notice;
}
export const settle = (subject: string) => { for (const closed of closeSubject(subject)) noticed(closed); };

const midnight = () => new Date().setHours(0, 0, 0, 0);
function watchBudget(projectId: string | undefined) {
  const project = projectId ? getProject(projectId) : undefined;
  if (!project || project.daily_budget_tokens <= 0) return;
  const spent = projectSpentSince(project.id, midnight());
  const share = spent / project.daily_budget_tokens;
  const level = share >= 1 ? 'spent' : share >= BUDGET_NEAR_SHARE ? 'near' : null;
  if (!level) return;
  const subject = `budget:${level}`;
  if (raisedSince(project.id, 'budget', midnight()).some((n) => n.subject === subject)) return;
  const percent = Math.round(share * PERCENT);
  raise({ project_id: project.id, subject, kind: 'budget', title: m().budgetNoticeTitle(project.name, percent), text: m().budgetNoticeText(spent, project.daily_budget_tokens), people: [] });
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
