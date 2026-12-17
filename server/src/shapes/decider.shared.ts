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

export interface DeciderWords { anyone: string; role: (name: string) => string; onePerson: string; roles: Record<string, string> }
export interface DeciderNames { roles: { id: string; name: string }[]; people: { id: string; name: string; disabled?: number }[] }
export const NO_DECIDER_NAMES: DeciderNames = { roles: [], people: [] };

export function deciderWord(words: DeciderWords, value: unknown, names: DeciderNames): string {
  const decider = deciderOf(value);
  if (decider.kind === 'anyone') return words.anyone;
  if (decider.kind === 'role') return words.role(names.roles.find((role) => role.id === decider.id)?.name || words.roles[decider.id] || decider.id);
  return names.people.find((person) => person.id === decider.id)?.name || words.onePerson;
}
