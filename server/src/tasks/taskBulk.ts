import { z } from 'zod';
import { STATUSES } from '../db.js';
import { CommandError, define, type Actor, type Touch } from '../platform/command.js';
import { queueChanged } from '../platform/lifecycle.js';
import { changeTask, taskArchive } from './taskCommands.js';

const MAX_BULK_TASKS = 500;

export interface BulkResult { id: string; ok: boolean; error?: string }
type BulkInput = z.infer<typeof tasksUpdate.input>;

export function eachTask(id: string, work: () => void): BulkResult {
  try {
    work();
    return { id, ok: true };
  } catch (e) {
    if (e instanceof CommandError) return { id, ok: false, error: e.message };
    throw e;
  }
}
export const touchedTasks = (results: BulkResult[]): Touch[] => results.filter((r) => r.ok).map((r) => ({ kind: 'task', id: r.id, act: 'changes' }));

function applyOne(id: string, input: BulkInput, actor: Actor): BulkResult {
  return eachTask(id, () => {
    if (input.archived !== undefined) taskArchive.run({ id, archived: input.archived }, actor);
    if (input.status !== undefined) changeTask({ id, status: input.status }, actor);
  });
}

export const tasksUpdate = define({
  name: 'tasks.update',
  effect: 'write',
  description: 'Change many tasks at once with one patch: archived true puts finished tasks into the archive (false brings them back), status moves them ("backlog" parks a task and stops its agent, "ready" queues it, "blocked" stops it, "done" closes it). Each task is changed on its own, archive first and status after; a task the rules keep where it is gets its reason and the others still change. Answers one result per id, in the order given.',
  input: z.object({
    ids: z.array(z.string()).min(1).max(MAX_BULK_TASKS).describe('Ids of the tasks to change, from task lists or the board.'),
    archived: z.boolean().optional(),
    status: z.enum(STATUSES).optional(),
  }).refine((patch) => patch.archived !== undefined || patch.status !== undefined, 'give archived or status'),
  run: (input, actor): { results: BulkResult[] } => {
    const results = [...new Set(input.ids)].map((id) => applyOne(id, input, actor));
    if (input.status !== undefined) queueChanged();
    return { results };
  },
  touches: (_, { results }) => touchedTasks(results),
});
