import { getServiceConnection, getTask, listServiceConnections, type ServiceConnection } from '../db.js';
import { signedBy } from '../people/people.ee.js';
import { CommandError, mayManage, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { authorService } from './services.shared.js';

export const CONNECTION_OWNERS = ['me', 'shared'] as const;
export type ConnectionOwner = (typeof CONNECTION_OWNERS)[number];
export const SHARED_ONLY = '';

export const authorOf = (task: { author: string }): string => task.author || signedBy();

export function viewerOf(actor: Actor): string {
  if (actor.kind !== 'agent') return signedBy(personOf(actor));
  const task = actor.taskId ? getTask(actor.taskId) : undefined;
  return task ? authorOf(task) : signedBy();
}

const seenBy = (c: ServiceConnection, viewer: string) => !c.person_id || c.person_id === viewer;
export const visibleConnections = (viewer: string): ServiceConnection[] => listServiceConnections().filter((c) => seenBy(c, viewer));

export function preferredConnection(candidates: ServiceConnection[], author: string): ServiceConnection | undefined {
  return candidates.find((c) => c.person_id && c.person_id === author) ?? candidates.find((c) => !c.person_id && c.ok);
}

export function findConnection(ref: string, viewer: string): ServiceConnection | undefined {
  const service = authorService(ref);
  if (service !== undefined) return preferredConnection(listServiceConnections().filter((c) => c.service === service), viewer);
  const seen = visibleConnections(viewer);
  return seen.find((one) => one.id === ref) ?? seen.find((one) => one.name.toLowerCase() === ref.toLowerCase());
}

export function ownerFor(whose: ConnectionOwner | undefined, actor: Actor): string {
  const manages = mayManage(actor);
  if ((whose ?? (manages ? 'shared' : 'me')) === 'me') return viewerOf(actor);
  if (!manages) throw new CommandError('forbidden', m().needManage);
  return '';
}

export function changeable(id: string, actor: Actor): ServiceConnection {
  const c = getServiceConnection(id);
  if (!c || !seenBy(c, viewerOf(actor))) throw new CommandError('not_found', m().connectionNotFound);
  if (!c.person_id && !mayManage(actor)) throw new CommandError('forbidden', m().needManage);
  return c;
}
