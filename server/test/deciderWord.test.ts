import { expect, test } from 'bun:test';
import { deciderWord, type DeciderWords } from '../src/shapes/decider.shared.js';

const words: DeciderWords = { anyone: 'anyone in the project', role: (name) => `the ${name} role`, onePerson: 'one person', roles: { member: 'Member' } };
const names = { roles: [{ id: 'member', name: '' }, { id: 'lead-reviewer', name: 'Lead reviewer' }], people: [{ id: 'p-ann', name: 'Ann' }] };

test('a person step on the route names who decides it: anyone, a role or one person', () => {
  expect(deciderWord(words, '', names)).toBe('anyone in the project');
  expect(deciderWord(words, undefined, names)).toBe('anyone in the project');
  expect(deciderWord(words, 'role:member', names)).toBe('the Member role');
  expect(deciderWord(words, 'role:lead-reviewer', names)).toBe('the Lead reviewer role');
  expect(deciderWord(words, 'role:gone', names)).toBe('the gone role');
  expect(deciderWord(words, 'person:p-ann', names)).toBe('Ann');
  expect(deciderWord(words, 'person:p-gone', names)).toBe('one person');
  expect(deciderWord(words, 'person:p-ann', { roles: [], people: [] })).toBe('one person');
});
