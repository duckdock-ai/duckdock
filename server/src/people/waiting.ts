import { taskReport, waitingOn, type Stage, type Task, type TaskReport } from '../db.js';
import { openWorkOf } from '../shapes/pipeline.shared.js';
import { m } from '../platform/i18n.js';
import { stepDeciders } from './deciders.js';
import { members, mode } from './people.ee.js';
import { holdRepeatLimit } from '../settings/config.js';

export const WAIT_KINDS = ['repeated', 'stopped', 'question', 'conflict', 'held', 'unfinished', 'unreported', 'accept', 'start'] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];
type Audience = 'author' | 'managers';
interface WaitRule { kind: WaitKind; when: (task: Task, report: TaskReport) => boolean; to: Audience[] }

const WAITS: WaitRule[] = [
  { kind: 'repeated', when: (task) => (task.status === 'review' || task.status === 'blocked') && task.hold_repeats >= holdRepeatLimit(), to: ['author', 'managers'] },
  { kind: 'stopped', when: (task) => task.status === 'blocked', to: ['author', 'managers'] },
  { kind: 'question', when: (task, report) => task.status === 'review' && report.held?.question === true, to: ['author'] },
  { kind: 'conflict', when: (task, report) => task.status === 'review' && !!report.held?.conflict, to: ['author', 'managers'] },
  { kind: 'held', when: (task, report) => task.status === 'review' && !!report.held, to: ['author', 'managers'] },
  { kind: 'unfinished', when: (task, report) => task.status === 'review' && openWorkOf(report.work)?.how === 'unfinished', to: ['author'] },
  { kind: 'unreported', when: (task, report) => task.status === 'review' && openWorkOf(report.work)?.how === 'unreported', to: ['author'] },
  { kind: 'accept', when: (task) => task.status === 'review', to: ['author'] },
  { kind: 'start', when: (task) => task.status === 'backlog' && waitingOn(task.id).some((asker) => !!asker.stage_id && asker.status !== 'done'), to: ['author', 'managers'] },
];

export interface Waiting {
  kind: WaitKind;
  people: string[];
  why: string;
}

export function addressees(task: Pick<Task, 'author'>, to: Audience[]): string[] {
  if (mode() === 'local') return [];
  const all = members();
  const author = all.find((p) => p.id === task.author);
  if (!author) return [];
  const ids = new Set<string>();
  if (to.includes('author')) ids.add(author.id);
  if (to.includes('managers')) for (const p of all) if (p.manage) ids.add(p.id);
  return [...ids];
}

let personStage: (task: Task) => Stage | null = () => null;
export function onPersonStage(fn: typeof personStage) { personStage = fn; }
const AT_PERSON_STEP: readonly WaitKind[] = ['accept', 'held', 'unfinished', 'unreported'];

function whyOf(report: TaskReport): string {
  const open = openWorkOf(report.work);
  if (!open) return '';
  if (open.how === 'unreported') return m().waitUnreported(open.said);
  return [open.unfinished, open.unmet.length ? m().waitUnmet(open.unmet.join('; ')) : ''].filter(Boolean).join(' ');
}

export function waitingOf(task: Task): Waiting | null {
  if (task.status !== 'review' && task.status !== 'blocked' && task.status !== 'backlog') return null;
  const report = taskReport(task);
  const rule = WAITS.find((w) => w.when(task, report));
  if (!rule) return null;
  const named = AT_PERSON_STEP.includes(rule.kind) ? stepDeciders(personStage(task)).people : [];
  return { kind: rule.kind, people: named.length ? named : addressees(task, rule.to), why: whyOf(report) };
}

export const authorOnly = (task: Pick<Task, 'author'>): string[] => addressees(task, ['author']);
export function authorName(task: Pick<Task, 'author'>): string {
  const people = members();
  return task.author && people.length > 1 ? people.find((p) => p.id === task.author)?.name ?? '' : '';
}
