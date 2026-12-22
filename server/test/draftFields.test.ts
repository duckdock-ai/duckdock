import { expect, test } from 'bun:test';
import { linesOf, listOf, namesOf, sentenceOf, shapeOf } from '../../web/src/platform/draftFields.js';

const known: Record<string, string> = { a1b2: 'Coder', c3d4: 'Build the todo app' };
const namer = (value: string) => (value === 'ref:epic' ? 'Epic: Todo app' : known[value] ?? null);

test('a draft field shows a person\'s words: ids and refs as names, lists as lines, never a raw key', () => {
  expect(sentenceOf('route_reason')).toBe('Route reason');
  expect(sentenceOf('agentId')).toBe('Agent id');
  expect(shapeOf('a1b2', { type: 'string' }, namer)).toBe('names');
  expect(namesOf(['ref:epic', 'c3d4'], namer)).toEqual(['Epic: Todo app', 'Build the todo app']);
  expect(shapeOf(['Tests pass.', 'README lists the commands.'], { type: 'array' }, namer)).toBe('list');
  expect(listOf([{ text: 'One', done: false }, 'Two'])).toEqual(['One', 'Two']);
  expect(linesOf('One\n\n  Two  \n')).toEqual(['One', 'Two']);
  expect(shapeOf('epic', { type: 'string', enum: ['task', 'epic'] }, namer)).toBe('choice');
  expect(shapeOf({ objective: 'Why', check: 'How' }, {}, namer)).toBe('group');
  expect(shapeOf('ref:missing', { type: 'string' }, namer)).toBe('text');
});
