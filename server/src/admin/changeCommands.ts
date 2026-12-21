import { z } from 'zod';
import { resolve, sep } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { blockersOf, changeById, deletedOf, emptyTrash, lastRedoable, lastUndoable, fieldText, laterChangeOf, putBefore, recentChanges, recordedBookkeeping, rowsOf, shownValue, trashed, whatOf, type Blocker, type ChangeRow } from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, actorKey, allows, define, isPerson, reverting, type Actor, type Effect } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { announce as signal, queueChanged } from '../platform/lifecycle.js';

const LISTED_CHANGES = 50;
const SHOWN_BLOCKERS = 3;

export interface ChangeShown { id: number; created: number; command: string; kind: string; by: string; by_name: string; summary: string; undone: boolean; mine: boolean }
export interface TrashShown { id: number; created: number; command: string; by_name: string; label: string; what: string; rows: number }

const whenOf = (at: number) => new Date(at).toLocaleString();

function blockerText(change: ChangeRow, blocker: Blocker): string {
  const { row } = blocker;
  if (!blocker.field) return blocker.gone ? m().changes.gone(row.label) : m().changes.back(row.label);
  const later = laterChangeOf(change, blocker);
  const now = shownValue(blocker.now);
  return later ? m().changes.fieldChangedBy(fieldText(blocker.field), row.label, now, later.by_name, whenOf(later.created)) : m().changes.fieldChanged(fieldText(blocker.field), row.label, now);
}

function mayRevert(change: ChangeRow, actor: Actor): void {
  if (change.reverted_by !== null) throw new CommandError('conflict', m().changes.alreadyUndone);
  if (change.by === actorKey(actor)) return;
  const own = actor.kind === 'agent' || actor.kind === 'rule';
  const effect: Effect = change.effect === 'destructive' ? 'destructive' : 'write';
  if (own || !allows(actor, effect)) throw new CommandError('forbidden', m().changes.notYours);
}

const PROJECTS_TABLE = 'projects';
const foldersLeft = (change: ChangeRow): string[] => rowsOf(change).flatMap((row) => {
  const folder = row.table === PROJECTS_TABLE && !row.before ? row.after?.repo_path : undefined;
  return typeof folder === 'string' && resolve(folder).startsWith(DUCKDOCK_HOME + sep) ? [folder] : [];
});

function revert(change: ChangeRow, actor: Actor, kind: 'undo' | 'redo'): { id: number; summary: string } {
  mayRevert(change, actor);
  if (recordedBookkeeping(change)) throw new CommandError('conflict', m().changes.recordedBeforeFix);
  const blockers = blockersOf(change);
  if (blockers.length) throw new CommandError('conflict', m().changes.blocked(blockers.slice(0, SHOWN_BLOCKERS).map((b) => blockerText(change, b)).join('; ')));
  reverting(change.id, kind, change.action);
  try { putBefore(change); } catch (e) { throw new CommandError('conflict', m().changes.blocked(m().changes.linked(e instanceof Error ? e.message : String(e)))); }
  for (const table of new Set(rowsOf(change).map((r) => r.table))) signal('rowsPutBack', { table, rows: rowsOf(change).filter((r) => r.table === table) });
  for (const table of new Set(rowsOf(change).filter((r) => !r.after).map((r) => r.table))) signal('rowsRestored', { table, keys: rowsOf(change).filter((r) => !r.after && r.table === table).map((r) => r.key) });
  announce({ type: 'state' });
  queueChanged();
  const what = whatOf(change);
  if (kind === 'redo') return { id: change.id, summary: m().changes.redone(what) };
  return { id: change.id, summary: [m().changes.undone(what), ...foldersLeft(change).map((folder) => m().changes.folderStays(folder))].join('. ') };
}

export const changeUndo = define({
  name: 'change.undo',
  effect: 'write',
  description: 'Undo a change made through DuckDock: every field it changed goes back to what it was, a row it added goes away, a row it deleted comes back (this is also how something is restored from the trash). Without id it undoes your own last change. With id (from change.list or trash.list) it undoes that change, also one made by someone else when you have the right to make it. When someone changed the same fields since, nothing is changed and the answer says which field, its value now and who changed it. The undo is itself a change: change.redo takes it back.',
  input: z.object({ id: z.number().int().positive().optional() }),
  run: ({ id }, actor) => {
    const change = id === undefined ? lastUndoable(actorKey(actor)) : changeById(id);
    if (!change) throw new CommandError(id === undefined ? 'invalid' : 'not_found', id === undefined ? m().changes.nothingToUndo : m().changes.missing);
    return revert(change, actor, 'undo');
  },
});

export const changeRedo = define({
  name: 'change.redo',
  effect: 'write',
  description: 'Redo what your last change.undo took back, as long as you made no other change since. Refused with the reason when someone changed the same fields since.',
  input: z.object({}),
  run: (_input, actor) => {
    const undo = lastRedoable(actorKey(actor));
    if (!undo) throw new CommandError('invalid', m().changes.nothingToRedo);
    return revert(undo, actor, 'redo');
  },
});

const shownChange = (actor: Actor) => (change: ChangeRow): ChangeShown => ({ id: change.id, created: change.created, command: change.command, kind: change.kind, by: change.by, by_name: change.by_name, summary: whatOf(change), undone: change.reverted_by !== null, mine: change.by === actorKey(actor) });

export const changeList = define({
  name: 'change.list',
  effect: 'read',
  description: `The latest changes made through DuckDock (up to ${LISTED_CHANGES}), newest first: id, the command, who made it, a one-line summary, and whether it is undone. mine: true lists only your own. Use an id with change.undo.`,
  input: z.object({ mine: z.boolean().default(false) }),
  run: ({ mine }, actor): ChangeShown[] => recentChanges(LISTED_CHANGES, mine ? actorKey(actor) : undefined).map(shownChange(actor)),
});

export const trashList = define({
  name: 'trash.list',
  effect: 'read',
  description: 'What was deleted and can still be restored, newest first: id, what it was, who deleted it and when. Restore one with change.undo and its id. Deletions are kept for 30 days, then forgotten.',
  input: z.object({}),
  run: (): TrashShown[] => trashed().map((change) => {
    const rows = rowsOf(change);
    const first = deletedOf(rows)[0];
    return { id: change.id, created: change.created, command: change.command, by_name: change.by_name, label: first?.label ?? '', what: first?.table ?? '', rows: deletedOf(rows).length };
  }),
});

export const trashEmpty = define({
  name: 'trash.empty',
  effect: 'destructive',
  description: 'Delete for good what is in the trash: all of it, or only the given ids from trash.list. It cannot be restored afterwards. Only a person empties the trash.',
  input: z.object({ ids: z.array(z.number().int().positive()).optional() }),
  run: ({ ids }, actor): { forgotten: number } => {
    if (!isPerson(actor)) throw new CommandError('forbidden', m().changes.emptyIsPersons);
    const forgotten = emptyTrash(ids);
    announce({ type: 'state' });
    return { forgotten };
  },
});
