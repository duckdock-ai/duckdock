import { expect, test } from 'bun:test';
import { deciderForViewer, type DeciderNames } from '../src/shapes/decider.shared.js';

const words = { anyone: 'anyone', role: (name: string) => `the ${name} role`, onePerson: 'one person', roles: {}, you: 'you', team: 'the team' };
const alone: DeciderNames = { roles: [], people: [] };
const team: DeciderNames = { roles: [{ id: 'leads', name: 'Leads' }], people: [{ id: 'ann', name: 'Ann' }, { id: 'bob', name: 'Bob' }, { id: 'gone', name: 'Gone', disabled: 1 }] };

test('a person step anyone may decide reads "you" for someone working alone and "the team" when there are others', () => {
  expect(deciderForViewer(words, undefined, alone, null)).toBe('you');
  expect(deciderForViewer(words, undefined, team, 'ann')).toBe('the team');
  expect(deciderForViewer(words, undefined, { ...team, people: [{ id: 'ann', name: 'Ann' }, { id: 'gone', name: 'Gone', disabled: 1 }] }, 'ann')).toBe('you');
});

test('a step given to one person reads "you" for them and their name for everyone else; a role reads as the role', () => {
  expect(deciderForViewer(words, 'person:ann', team, 'ann')).toBe('you');
  expect(deciderForViewer(words, 'person:ann', team, 'bob')).toBe('Ann');
  expect(deciderForViewer(words, 'role:leads', team, 'bob')).toBe('the Leads role');
});
