import { expect, test } from 'bun:test';
import { paletteRows, ranked, type Entry } from '../../web/src/shell/paletteRows.js';

const LIMIT = 6;
const entry = (id: string, label: string, kind: Entry['kind'], about = ''): Entry => ({ id, label, about, kind, act: 'open' });
const recent = [entry('skill:dataviz', '/dataviz', 'skills', 'Skill · Charts for any board'), entry('view:people', 'People', 'screens', 'Who works on the board')];
const local = [
  entry('slash:state', '/state', 'chat', 'Information · What the project is doing'),
  entry('slash:board', '/board', 'chat', 'Navigation · Open the board'),
  entry('lead:review', '/review', 'skills', 'Review the changes on the board'),
  entry('skill:dataviz', '/dataviz', 'skills', 'Skill · Charts for any board'),
  entry('view:board', 'Board', 'screens', 'Screen of this project'),
];
const found = [entry('task:p:1', 'Fix the state line in the status bar', 'tasks', 'Backlog'), entry('task:p:2', 'Statement export', 'tasks', 'Backlog')];
const shown = (query: string, kept = recent) => paletteRows(kept, ranked(local, query), query, LIMIT).map((row) => `${row.group}:${row.entry.id}`);

test('recent places show only before the person types', () => {
  expect(shown('').slice(0, 2)).toEqual(['recent:skill:dataviz', 'recent:view:people']);
  expect(shown('board').some((row) => row.startsWith('recent:'))).toBe(false);
});

test('skills and agent commands wait for a slash, the own chat commands do not', () => {
  expect(shown('board')).toEqual(['screens:view:board', 'chat:slash:board']);
  expect(shown('/')).toEqual(['chat:slash:state', 'chat:slash:board', 'skills:lead:review', 'skills:skill:dataviz']);
  expect(shown('/rev')).toEqual(['skills:lead:review']);
});

test('the group holding the closest match comes first, and its closest row leads it', () => {
  const rows = (query: string) => paletteRows([], [...ranked(local, query), ...found], query, LIMIT).map((row) => `${row.group}:${row.entry.id}`);
  expect(rows('state')).toEqual(['chat:slash:state', 'tasks:task:p:2', 'tasks:task:p:1']);
  expect(rows('/sta')[0]).toBe('chat:slash:state');
  expect(rows('statement')[0]).toBe('tasks:task:p:2');
});
