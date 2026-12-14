export type TaskState = 'backlog' | 'ready' | 'running' | 'review' | 'done' | 'blocked';

export const MOVER = { dock: 'dock', lead: 'lead', person: 'operator' } as const;

const PERSON_MOVES: Record<TaskState, readonly TaskState[]> = {
  backlog: ['ready', 'done'],
  ready: ['backlog', 'done'],
  running: ['backlog', 'blocked', 'done'],
  review: ['backlog', 'ready', 'done'],
  blocked: ['ready', 'backlog', 'done'],
  done: ['ready', 'backlog'],
};
const LEAD_MOVES: readonly TaskState[] = ['backlog', 'ready'];
export const AGENTS_ONLY: readonly TaskState[] = ['running', 'review'];

export const personMoves = (from: TaskState): readonly TaskState[] => PERSON_MOVES[from];
export const leadMoves = (from: TaskState): readonly TaskState[] => PERSON_MOVES[from].filter((to) => LEAD_MOVES.includes(to));

export interface StatusMove { from: TaskState; to: TaskState; by: string; why: string; skips: boolean; person: boolean }
const STATES: readonly string[] = ['backlog', 'ready', 'running', 'review', 'done', 'blocked'];
const isState = (value: unknown): value is TaskState => typeof value === 'string' && STATES.includes(value);

export function readMove(detail: string | null | undefined): StatusMove | null {
  let read: unknown;
  try { read = JSON.parse(detail || 'null'); } catch { return null; }
  if (typeof read !== 'object' || read === null || !('from' in read) || !('to' in read)) return null;
  const { from, to } = read;
  if (!isState(from) || !isState(to)) return null;
  const by = 'by' in read && typeof read.by === 'string' ? read.by : MOVER.dock;
  const why = 'why' in read && typeof read.why === 'string' ? read.why : '';
  const skips = 'skips' in read && read.skips === true;
  const person = 'person' in read && read.person === true;
  return { from, to, by, why, skips, person };
}

export const STATUS_EVENT = 'status';
