export const DECIDER_SETTING = 'decider';
export type Decider = { kind: 'anyone' } | { kind: 'role'; id: string } | { kind: 'person'; id: string };
const ROLE = 'role:';
const PERSON = 'person:';

export function deciderOf(value: unknown): Decider {
  if (typeof value !== 'string') return { kind: 'anyone' };
  if (value.startsWith(ROLE) && value.length > ROLE.length) return { kind: 'role', id: value.slice(ROLE.length) };
  if (value.startsWith(PERSON) && value.length > PERSON.length) return { kind: 'person', id: value.slice(PERSON.length) };
  return { kind: 'anyone' };
}
export const deciderValue = (decider: Decider): string => (decider.kind === 'anyone' ? '' : `${decider.kind === 'role' ? ROLE : PERSON}${decider.id}`);
