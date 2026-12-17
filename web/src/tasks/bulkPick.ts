export type Moves<S extends string> = (from: S) => readonly S[];
export interface BulkTask<S extends string> { id: string; status: S; kind?: string | undefined; archived?: number | null | undefined }
export type BulkAction = 'discuss' | 'backlog' | 'stop' | 'start' | 'done' | 'archive' | 'restore';
export type Skip<S extends string> = { reason: 'already' | 'from'; status: S; count: number } | { reason: 'epic' | 'archived' | 'unfinished' | 'live'; count: number };
export interface Offer<S extends string, T extends BulkTask<S>> { action: BulkAction; ready: T[]; skipped: Skip<S>[] }
export type BulkPatch = { status: string } | { archived: boolean };

const MOVES: Partial<Record<BulkAction, string>> = { backlog: 'backlog', stop: 'blocked', start: 'ready', done: 'done' };
const FINISHED = 'done';
export const DISCUSSED: readonly string[] = ['running', 'ready'];
export const BULK_ACTIONS: BulkAction[] = ['discuss', 'backlog', 'stop', 'start', 'done', 'archive', 'restore'];
export const patchOf = (action: BulkAction): BulkPatch => {
  const status = MOVES[action];
  return status ? { status } : { archived: action === 'archive' };
};

type Why<S extends string> = { reason: 'already' | 'from'; status: S } | { reason: 'epic' | 'archived' | 'unfinished' | 'live' } | null;
function whyNot<S extends string>(task: BulkTask<S>, action: BulkAction, moves: Moves<S>): Why<S> {
  if (action === 'restore') return task.archived ? null : { reason: 'live' };
  if (task.archived) return { reason: 'archived' };
  if (action === 'archive') return task.status === FINISHED ? null : { reason: 'unfinished' };
  if (task.kind === 'epic') return { reason: 'epic' };
  if (action === 'discuss') return DISCUSSED.includes(task.status) ? null : { reason: 'from', status: task.status };
  const to = MOVES[action];
  if (!to || task.status === to) return { reason: 'already', status: task.status };
  return moves(task.status).some((next) => next === to) ? null : { reason: 'from', status: task.status };
}

const sameWhy = <S extends string>(skip: Skip<S>, why: NonNullable<Why<S>>) => skip.reason === why.reason && (!('status' in why) || ('status' in skip && skip.status === why.status));
function offerOf<S extends string, T extends BulkTask<S>>(tasks: T[], action: BulkAction, moves: Moves<S>): Offer<S, T> {
  const ready: T[] = [];
  const skipped: Skip<S>[] = [];
  for (const task of tasks) {
    const why = whyNot(task, action, moves);
    if (!why) { ready.push(task); continue; }
    const known = skipped.find((skip) => sameWhy(skip, why));
    if (known) known.count += 1; else skipped.push({ ...why, count: 1 });
  }
  return { action, ready, skipped };
}

export const bulkOffers = <S extends string, T extends BulkTask<S>>(tasks: T[], moves: Moves<S>): Offer<S, T>[] => BULK_ACTIONS.map((action) => offerOf(tasks, action, moves)).filter((o) => o.ready.length > 0);

export const rowMoves = <S extends string>(task: BulkTask<S>, moves: Moves<S>): readonly S[] => (task.kind === 'epic' || task.archived ? [] : moves(task.status));
