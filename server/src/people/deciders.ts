import { mayManage, personOf, type Actor } from '../platform/command.js';
import { DECIDER_SETTING, deciderOf, type Decider } from '../shapes/decider.shared.js';
import type { Stage } from '../db.js';
import { members, mode, roleIdOf, roles, signedBy } from './people.ee.js';

export interface StepDeciders { kind: Decider['kind']; people: string[]; roleName: string }
const ANYONE: StepDeciders = { kind: 'anyone', people: [], roleName: '' };

export function stepDeciders(stage: Pick<Stage, 'settings'> | null | undefined): StepDeciders {
  const decider = deciderOf(stage?.settings?.[DECIDER_SETTING]);
  if (decider.kind === 'anyone' || mode() === 'local') return ANYONE;
  if (decider.kind === 'person') return { kind: 'person', people: [decider.id], roleName: '' };
  return {
    kind: 'role',
    people: members().filter((person) => roleIdOf(person.id) === decider.id).map((person) => person.id),
    roleName: roles().find((role) => role.id === decider.id)?.name || decider.id,
  };
}

export function mayDecide(value: unknown, actor: Actor): boolean {
  const decider = deciderOf(value);
  if (decider.kind === 'anyone') return true;
  if (actor.kind === 'agent' || (actor.kind === 'rule' && !actor.person)) return false;
  const person = personOf(actor);
  if (person ? person.manage : mayManage(actor)) return true;
  const id = signedBy(person);
  return decider.kind === 'person' ? decider.id === id : roleIdOf(id) === decider.id;
}
