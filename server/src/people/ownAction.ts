import { isPerson, type Actor } from '../platform/command.js';

const OWN_WINDOW_MS = 5000;
const marks = new Map<string, number>();

export function markOwn(taskId: string, actor: Actor) { if (isPerson(actor)) marks.set(taskId, Date.now()); }
export function wasOwn(taskId: string): boolean {
  const at = marks.get(taskId);
  marks.delete(taskId);
  return at !== undefined && Date.now() - at < OWN_WINDOW_MS;
}
