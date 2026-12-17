import { mayManage, personOf, type Actor } from '../platform/command.js';
import { deciderOf } from '../shapes/decider.shared.js';
import { members, roleIdOf, signedBy } from './people.ee.js';

export function decidersOf(value: unknown): string[] {
  const decider = deciderOf(value);
  if (decider.kind === 'anyone') return [];
  if (decider.kind === 'person') return [decider.id];
  return members().filter((person) => roleIdOf(person.id) === decider.id).map((person) => person.id);
}

export function mayDecide(value: unknown, actor: Actor): boolean {
  const decider = deciderOf(value);
  if (decider.kind === 'anyone') return true;
  if (actor.kind === 'rule' || actor.kind === 'agent') return false;
  if (mayManage(actor)) return true;
  const id = signedBy(personOf(actor));
  return decider.kind === 'person' ? decider.id === id : roleIdOf(id) === decider.id;
}
