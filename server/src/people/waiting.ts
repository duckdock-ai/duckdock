import { taskReport, waitingOn, type Stage, type Task, type TaskReport } from '../db.js';
import { stepDeciders } from './deciders.js';
import { members, mode } from './people.ee.js';
import { holdRepeatLimit } from '../settings/config.js';

export const WAIT_KINDS = ['repeated', 'stopped', 'question', 'held', 'accept', 'start'] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];
type Audience = 'author' | 'managers';
interface WaitRule { kind: WaitKind; when: (task: Task, report: TaskReport) => boolean; to: Audience[] }

const WAITS: WaitRule[] = [
  { kind: 'repeated', when: (task) => (task.status === 'review' || task.status === 'blocked') && task.hold_repeats >= holdRepeatLimit(), to: ['author', 'managers'] },
  { kind: 'stopped', when: (task) => task.status === 'blocked', to: ['author', 'managers'] },
  { kind: 'question', when: (task, report) => task.status === 'review' && report.held?.question === true, to: ['author'] },
  { kind: 'held', when: (task, report) => task.status === 'review' && !!report.held, to: ['author', 'managers'] },
  { kind: 'accept', when: (task) => task.status === 'review', to: ['author'] },
  { kind: 'start', when: (task) => task.status === 'backlog' && waitingOn(task.id).some((asker) => !!asker.stage_id && asker.status !== 'done'), to: ['author', 'managers'] },
];

export interface Waiting {
  kind: WaitKind;
  people: string[];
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
const AT_PERSON_STEP: readonly WaitKind[] = ['accept', 'held'];

export function waitingOf(task: Task): Waiting | null {
  if (task.status !== 'review' && task.status !== 'blocked' && task.status !== 'backlog') return null;
  const report = taskReport(task);
  const rule = WAITS.find((w) => w.when(task, report));
  if (!rule) return null;
  const named = AT_PERSON_STEP.includes(rule.kind) ? stepDeciders(personStage(task)).people : [];
  return { kind: rule.kind, people: named.length ? named : addressees(task, rule.to) };
}

export const authorOnly = (task: Pick<Task, 'author'>): string[] => addressees(task, ['author']);
export function authorName(task: Pick<Task, 'author'>): string {
  const people = members();
  return task.author && people.length > 1 ? people.find((p) => p.id === task.author)?.name ?? '' : '';
}
