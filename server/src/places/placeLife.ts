import { getTask } from '../db.js';
import { when } from '../platform/lifecycle.js';
import { reconcileContainers } from './docker.js';
import { LOCAL_PLACE } from './local.js';
import { placeFor, placeKindOf } from './places.js';

const STILL_WORKING = new Set(['ready', 'running', 'review']);

async function release(taskId: string): Promise<void> {
  const task = getTask(taskId);
  if (!task?.placed_on || task.placed_on === LOCAL_PLACE) return;
  const place = placeFor(task, null, null, { place_id: null });
  await placeKindOf(place.kind)?.release(taskId);
}

export function watchPlaces(): void {
  when('runOver', ({ taskId }) => { void release(taskId).catch(() => undefined); });
  when('taskFailed', ({ taskId }) => { void release(taskId).catch(() => undefined); });
}

export const reconcilePlaces = (): Promise<void> => reconcileContainers((taskId) => {
  const task = getTask(taskId);
  return !!task && !task.archived && STILL_WORKING.has(task.status);
});
